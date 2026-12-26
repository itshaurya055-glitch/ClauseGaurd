"""Controlled v2 retraining experiment.

Pre-registered fixed settings (NOT tuned on candidate.csv or pilot_commercial.csv):
  - Base model:   distilbert-base-uncased
  - Seed:         42
  - Epochs:       10 (best checkpoint selected strictly on synthetic val macro F1)
  - Learning rate: 5e-5 (AdamW)
  - Batch size:   16
  - Max length:   128 tokens
  - Split:        stratified 85% train / 15% val (random_state=42)
  - Threshold:    chosen strictly on synthetic val holdout (max error-detection F1, coverage >= 60%)
  - Outputs:      training/synthetic_merged_v2.csv, training/best_v2/, model_v2/
                  (keeps training/synthetic.csv and model/ [v1] completely untouched!)
"""

import csv
import json
import os
import random
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pandas as pd
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import train_test_split
from tokenizers import Tokenizer
from transformers import AutoModelForSequenceClassification, AutoTokenizer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "src"))
from rules import classify as rule_classify  # updated src/rules.py

# Fixed pre-registered hyperparameters
SEED = 42
EPOCHS = 10
LR = 5e-5
BATCH_SIZE = 16
MAX_LEN = 128
VAL_FRAC = 0.15
MIN_COVERAGE = 0.60
NAME = "distilbert-base-uncased"

# 25 varied, original Other|none clauses to bring Other|none from 50 -> 75 (matching all 12 core classes).
# Written fresh — NOT copied from candidate.csv or pilot_commercial.csv.
EXTRA_OTHER_NONE = [
    "The initial tenancy term shall run for eleven calendar months beginning on the agreed handover date and does not renew automatically.",
    "Monthly electricity and water consumption charges shall be paid directly by the occupant as reflected on individual utility meters.",
    "Municipal property taxes, land revenue, and ownership-level statutory dues remain the property owner's sole obligation.",
    "The owner or an authorized representative may enter the flat for periodic inspection after providing at least 24 hours' advance written intimation.",
    "In a genuine emergency involving immediate danger to life, fire, or bursting water lines, the owner may enter without prior intimation.",
    "Any written communication under this agreement shall be delivered by speed post, registered courier, or email to the contact details recorded in the schedule.",
    "The parties confirm that the address and email IDs recorded in Schedule A shall serve for all formal correspondence unless updated in writing.",
    "The landlord shall not be responsible for utility dues consumed during the tenancy, and the tenant shall not owe arrears predating handover.",
    "Any tax deducted at source or statutory levy connected to rent payments shall be handled as prescribed by prevailing tax law.",
    "Before taking possession, both sides shall record opening electricity, water, and piped gas meter readings in writing.",
    "The apartment shall be occupied exclusively by the tenant and declared immediate family members for lawful residential living.",
    "The tenant may not assign, sub-license, or transfer occupancy rights over the premises to any third party without signed owner consent.",
    "This deed grants only temporary residential occupation and does not transfer any ownership or proprietary title in the immovable property.",
    "Any renewal beyond the initial term requires a fresh written agreement signed voluntarily by both landlord and tenant.",
    "The landlord agrees to hand over a clear set of main door keys, letterbox keys, and society gate passes on commencement.",
    "No commercial business, retail counter, or storage of hazardous chemicals may be carried on inside the residential flat.",
    "At handover, the tenant shall return all keys, access cards, and parking stickers against a simple signed acknowledgment.",
    "Disputes that cannot be resolved through calm discussion shall be referred to the competent Rent Authority or local civil court.",
    "This agreement constitutes the complete understanding between the parties and overrides any earlier verbal discussion or text message.",
    "Modifications or extensions to these terms are valid only when documented in writing and signed by both sides.",
    "If any single clause is ruled unenforceable by a court, the remaining provisions continue to operate independently.",
    "Both parties confirm they signed this agreement freely after reading every page and having the chance to seek independent legal advice.",
    "Routine society common-area guidelines on waste segregation, lift etiquette, and quiet hours apply to every resident.",
    "Each party retains one signed original counterpart executed on stamp paper of the value applicable in the state.",
    "The landlord confirms clear authority to let out the premises and promises peaceful enjoyment during lawful occupancy.",
]


def build_merged_dataset() -> Path:
    s1 = pd.read_csv(HERE / "synthetic.csv").dropna(subset=["clause_text", "type", "risk"])
    s2 = pd.read_csv(ROOT / "data" / "synthetic_v2.csv").dropna(subset=["clause_text", "type", "risk"])
    extra = pd.DataFrame(
        [{"clause_text": t, "type": "Other", "risk": "none"} for t in EXTRA_OTHER_NONE]
    )
    merged = pd.concat([s1[["clause_text", "type", "risk"]], s2[["clause_text", "type", "risk"]], extra], ignore_index=True)
    merged["clause_text"] = merged["clause_text"].str.strip()
    merged["type"] = merged["type"].str.strip()
    merged["risk"] = merged["risk"].str.strip()
    merged = merged.drop_duplicates("clause_text", keep="first").reset_index(drop=True)

    # Guard: ensure zero overlap with either real evaluation set
    for eval_name in ("candidate.csv", "pilot_commercial.csv"):
        eval_path = ROOT / "data" / eval_name
        if eval_path.exists():
            edf = pd.read_csv(eval_path)
            eval_texts = set(edf["clause_text"].astype(str).str.strip().str.lower())
            overlap = merged[merged["clause_text"].str.lower().isin(eval_texts)]
            assert len(overlap) == 0, f"Leakage with {eval_name}: {len(overlap)} rows!"

    out_path = HERE / "synthetic_merged_v2.csv"
    merged.to_csv(out_path, index=False)
    print(f"Saved merged dataset: {out_path} ({len(merged)} rows)")
    counts = Counter(zip(merged["type"], merged["risk"]))
    for k in sorted(counts):
        print(f"  {k[0]:15s} | {k[1]:5s} : {counts[k]}")
    assert len(counts) == 13, f"Expected 13 classes, got {len(counts)}"
    return out_path


def load_onnx_predictor(model_dir: Path):
    tok = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
    tok.enable_truncation(max_length=MAX_LEN)
    labels = json.loads((model_dir / "labels.json").read_text(encoding="utf-8"))
    sess = ort.InferenceSession(str(model_dir / "model.onnx"), providers=["CPUExecutionProvider"])

    def predict_fn(text: str):
        enc = tok.encode(text)
        ids = np.array([enc.ids], dtype=np.int64)
        mask = np.array([enc.attention_mask], dtype=np.int64)
        logits = sess.run(None, {"input_ids": ids, "attention_mask": mask})[0][0]
        shifted = logits - np.max(logits)
        probs = np.exp(shifted) / np.sum(np.exp(shifted))
        idx = int(np.argmax(probs))
        tp, rk = labels[idx].split("|", 1)
        return {"type": tp, "risk": rk, "confidence": float(probs[idx]), "label": labels[idx]}

    return predict_fn, labels


def select_threshold_on_val(val_df: pd.DataFrame, predict_fn):
    rows = []
    for _, r in val_df.iterrows():
        m = predict_fn(r["clause_text"])
        rl = rule_classify(r["clause_text"])
        rows.append({
            "true": r["label"],
            "pred": m["label"],
            "conf": m["confidence"],
            "correct": m["label"] == r["label"],
            "rule_high": rl["risk"] == "high",
            "model_check": m["risk"] == "check",
        })
    df = pd.DataFrame(rows)
    best = None
    print("\n--- v2 threshold sweep (VALIDATION HOLDOUT ONLY) ---")
    print(f"{'thr':>5} {'cov%':>6} {'flagged':>7} {'kept_acc':>9} {'err_caught%':>12} {'flag_F1':>8}")
    for thr in [0.50, 0.60, 0.70, 0.75, 0.80, 0.85, 0.88, 0.90, 0.92, 0.95]:
        flagged = (df.rule_high & df.model_check) | (df.conf < thr)
        kept = ~flagged
        err = ~df.correct
        cov = kept.mean() * 100
        kept_acc = df.loc[kept, "correct"].mean() if kept.any() else 0.0
        err_rec = (flagged & err).sum() / err.sum() if err.any() else 0.0
        err_prec = (flagged & err).sum() / flagged.sum() if flagged.any() else 0.0
        ff1 = 2 * err_prec * err_rec / (err_prec + err_rec) if (err_prec + err_rec) > 0 else 0.0
        print(f"{thr:5.2f} {cov:6.1f} {flagged.sum():7d} {kept_acc:9.3f} {err_rec*100:11.1f}% {ff1:8.3f}")
        if cov >= MIN_COVERAGE * 100 and (best is None or ff1 > best["flag_f1"]):
            best = {
                "confidence_threshold": thr,
                "selected_on": f"v2_validation_holdout_only ({len(val_df)} synthetic rows, seed={SEED})",
                "criterion": "max error-detection F1 subject to coverage >= 60%",
                "val_coverage": round(float(kept.mean()), 4),
                "val_kept_accuracy": round(float(kept_acc), 4),
                "val_errors_caught": round(float(err_rec), 4),
                "flag_f1": round(float(ff1), 4),
            }
    return best


def eval_system(name: str, df: pd.DataFrame, predict_fn=None, thr: float | None = None, is_rules: bool = False):
    y_true = df["label"].tolist()
    preds = []
    kept_true, kept_pred = [], []
    flagged_count = 0
    rule_disagree = 0
    low_conf = 0
    false_high_raw = 0
    false_high_kept = 0
    true_high = 0
    missed_high_raw = 0
    missed_high_auto = 0  # true high that was NOT flagged needs_review AND NOT predicted high

    for _, r in df.iterrows():
        txt = r["clause_text"]
        t_lbl = r["label"]
        t_risk = t_lbl.split("|", 1)[1]
        rl = rule_classify(txt)
        if is_rules:
            p_lbl = f"{rl['type']}|{rl['risk']}"
            p_risk = rl["risk"]
            flagged = False
        else:
            m = predict_fn(txt)
            p_lbl = m["label"]
            p_risk = m["risk"]
            dis = (rl["risk"] == "high" and m["risk"] == "check") if thr is not None else False
            lc = (m["confidence"] < thr) if thr is not None else False
            flagged = dis or lc
            if dis:
                rule_disagree += 1
            if lc:
                low_conf += 1

        preds.append(p_lbl)
        if t_risk == "high":
            true_high += 1
            if p_risk != "high":
                missed_high_raw += 1
                if not flagged:
                    missed_high_auto += 1
        elif p_risk == "high":
            false_high_raw += 1
            if not flagged:
                false_high_kept += 1

        if flagged:
            flagged_count += 1
        else:
            kept_true.append(t_lbl)
            kept_pred.append(p_lbl)

    errs = sum(a != b for a, b in zip(y_true, preds))
    caught = sum((a != b) and (
        (not is_rules) and (thr is not None) and (
            (rule_classify(r["clause_text"])["risk"] == "high" and predict_fn(r["clause_text"])["risk"] == "check")
            or predict_fn(r["clause_text"])["confidence"] < thr
        )
    ) for a, b, (_, r) in zip(y_true, preds, df.iterrows()))

    print(f"\n[{name}]")
    if thr is None:
        acc = accuracy_score(y_true, preds)
        mf1 = f1_score(y_true, preds, average="macro", zero_division=0)
        wf1 = f1_score(y_true, preds, average="weighted", zero_division=0)
        print(f"  Coverage: 100.0% ({len(df)}/{len(df)}) | Accuracy: {acc:.4f} ({len(df)-errs}/{len(df)}) | Macro F1: {mf1:.4f} | Weighted F1: {wf1:.4f}")
        print(f"  True high-risk: {true_high} | Missed high-risk: {missed_high_raw}/{true_high if true_high else 0} | False high-risk alarms: {false_high_raw}")
        print(f"  Per-label predicted counts: {dict(sorted(Counter(preds).items()))}")
    else:
        cov = len(kept_true) / len(df) * 100
        k_acc = accuracy_score(kept_true, kept_pred) if kept_true else 0.0
        k_mf1 = f1_score(kept_true, kept_pred, average="macro", zero_division=0) if kept_true else 0.0
        print(f"  Coverage: {cov:.1f}% ({len(kept_true)}/{len(df)}) | Flagged needs_review: {flagged_count}/{len(df)} [rule_disagree={rule_disagree}, low_conf={low_conf}]")
        print(f"  Kept accuracy: {k_acc:.4f} ({sum(a==b for a,b in zip(kept_true, kept_pred))}/{len(kept_true)}) | Kept macro F1: {k_mf1:.4f} | Errors caught: {caught}/{errs} ({(caught/errs*100) if errs else 0:.1f}%)")
        print(f"  True high-risk: {true_high} | Missed high-risk (unflagged auto): {missed_high_auto}/{true_high if true_high else 0} | False high-risk alarms (auto-shown high): {false_high_kept} (raw before guard: {false_high_raw})")
        kept_counts = Counter(kept_pred)
        if flagged_count:
            kept_counts["needs_review"] = flagged_count
        print(f"  Per-label output counts: {dict(sorted(kept_counts.items()))}")


def main():
    random.seed(SEED)
    np.random.seed(SEED)
    torch.manual_seed(SEED)
    device = "cuda" if torch.cuda.is_available() else "cpu"

    print(f"=== FIXED PRE-REGISTERED SETTINGS: model={NAME}, epochs={EPOCHS}, lr={LR}, batch={BATCH_SIZE}, max_len={MAX_LEN}, seed={SEED}, device={device} ===")
    merged_path = build_merged_dataset()
    syn = pd.read_csv(merged_path)
    syn["label"] = syn["type"].str.strip() + "|" + syn["risk"].str.strip()
    labels = sorted(syn["label"].unique())

    train_df, val_df = train_test_split(syn, test_size=VAL_FRAC, stratify=syn["label"], random_state=SEED)
    val_y = [labels.index(l) for l in val_df["label"]]
    print(f"\nSplit: train={len(train_df)}, val={len(val_df)} (13 classes)")

    tok = AutoTokenizer.from_pretrained(NAME)
    model = AutoModelForSequenceClassification.from_pretrained(NAME, num_labels=len(labels)).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=LR)
    enc = lambda texts: tok(list(texts), truncation=True, padding=True, max_length=MAX_LEN, return_tensors="pt")

    best_dir = HERE / "best_v2"
    best_f1 = -1.0
    best_epoch = -1
    for epoch in range(EPOCHS):
        model.train()
        rows = train_df.sample(frac=1, random_state=epoch)
        for i in range(0, len(rows), BATCH_SIZE):
            b = rows.iloc[i : i + BATCH_SIZE]
            y = torch.tensor([labels.index(l) for l in b["label"]]).to(device)
            loss = model(**enc(b["clause_text"]).to(device), labels=y).loss
            loss.backward()
            opt.step()
            opt.zero_grad()
        model.eval()
        with torch.no_grad():
            pred = model(**enc(val_df["clause_text"]).to(device)).logits.argmax(1).cpu()
        score = f1_score(val_y, pred, average="macro")
        print(f"epoch {epoch} val F1 {score:.3f}")
        if score > best_f1:
            best_f1 = score
            best_epoch = epoch
            model.save_pretrained(best_dir)

    print(f"Best v2 validation checkpoint: epoch {best_epoch} (PyTorch val macro F1 = {best_f1:.4f})")

    # Export quantized ONNX into model_v2/ (keeping model/ [v1] untouched!)
    model_v2_dir = ROOT / "model_v2"
    os.makedirs(model_v2_dir, exist_ok=True)
    export_model = AutoModelForSequenceClassification.from_pretrained(best_dir, attn_implementation="eager").eval()
    export_model.config.return_dict = False
    x = enc(["sample clause"])
    full_onnx = str(model_v2_dir / "full.onnx")
    quant_onnx = str(model_v2_dir / "model.onnx")
    torch.onnx.export(
        export_model,
        (x["input_ids"], x["attention_mask"]),
        full_onnx,
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={"input_ids": {0: "b", 1: "s"}, "attention_mask": {0: "b", 1: "s"}, "logits": {0: "b"}},
        opset_version=17,
        dynamo=False,
    )
    quantize_dynamic(full_onnx, quant_onnx, weight_type=QuantType.QInt8)
    os.remove(full_onnx)
    tok.backend_tokenizer.save(str(model_v2_dir / "tokenizer.json"))
    (model_v2_dir / "labels.json").write_text(json.dumps(labels, indent=2), encoding="utf-8")

    v1_pred, _ = load_onnx_predictor(ROOT / "model")
    v1_thr = float(json.loads((ROOT / "model" / "threshold.json").read_text(encoding="utf-8"))["confidence_threshold"])
    v2_pred, _ = load_onnx_predictor(model_v2_dir)

    # Choose v2 threshold STRICTLY on synthetic validation holdout
    v2_thr_info = select_threshold_on_val(val_df, v2_pred)
    v2_thr = float(v2_thr_info["confidence_threshold"])
    (model_v2_dir / "threshold.json").write_text(json.dumps(v2_thr_info, indent=2), encoding="utf-8")
    print(f"\nSaved model_v2/threshold.json: {json.dumps(v2_thr_info)}")

    # Full comparison on synthetic v2 val holdout + BOTH real evaluation sets
    datasets = [("VALIDATION HOLDOUT (v2 synthetic, includes true high-risk)", val_df)]
    for label_name, fname in [
        ("REAL SET 1: candidate.csv (cleaned residential templates)", "candidate.csv"),
        ("REAL SET 2: pilot_commercial.csv (LAWCA-001 pilot)", "pilot_commercial.csv"),
    ]:
        df = pd.read_csv(ROOT / "data" / fname).dropna(subset=["clause_text", "type", "risk"])
        df["label"] = df["type"].str.strip() + "|" + df["risk"].str.strip()
        datasets.append((label_name, df))

    for ds_name, df in datasets:
        print(f"\n==================== {ds_name} ({len(df)} rows) ====================")
        print(f"True label counts: {dict(sorted(Counter(df['label']).items()))}")
        eval_system("RULES ONLY (updated src/rules.py)", df, is_rules=True)
        eval_system("v1 MODEL-ONLY (model/)", df, predict_fn=v1_pred, thr=None)
        eval_system(f"v1 + HYBRID (thr={v1_thr})", df, predict_fn=v1_pred, thr=v1_thr)
        eval_system("v2 MODEL-ONLY (model_v2/)", df, predict_fn=v2_pred, thr=None)
        eval_system(f"v2 + HYBRID (thr={v2_thr})", df, predict_fn=v2_pred, thr=v2_thr)

    print(f"\nmodel_v2/model.onnx size: {os.path.getsize(quant_onnx)/1e6:.2f} MB")


if __name__ == "__main__":
    main()
