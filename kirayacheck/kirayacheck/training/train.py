import json, random, sys, numpy as np, pandas as pd, torch
from pathlib import Path
from sklearn.metrics import classification_report, f1_score
from sklearn.model_selection import train_test_split
from transformers import AutoTokenizer, AutoModelForSequenceClassification
from onnxruntime.quantization import quantize_dynamic, QuantType
import onnxruntime as ort, os

# Support both Colab (flat folder) and local repo (kirayacheck/training/)
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
if (ROOT / "src" / "rules.py").exists():
    sys.path.insert(0, str(ROOT / "src"))
    from rules import classify   # keyword baseline from src/rules.py
else:
    from app import classify     # fallback for flat Colab layout

SEED = 42
EPOCHS = 10
LR = 5e-5
BATCH_SIZE = 16
MAX_LEN = 128
NAME = "distilbert-base-uncased"

random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)
device = "cuda" if torch.cuda.is_available() else "cpu"

def resolve(name, fallback):
    p = HERE / name
    return str(p if p.exists() else fallback)

def load(path):
    df = pd.read_csv(path).dropna(subset=["clause_text", "type", "risk"])
    df["label"] = df["type"].str.strip() + "|" + df["risk"].str.strip()
    return df

# Load synthetic data ONLY for training & validation.
# test_clauses.csv is NEVER used for training, checkpoint selection, or hyperparameter tuning.
syn = load(resolve("synthetic.csv", HERE / "synthetic.csv")).drop_duplicates("clause_text")
test_path = resolve("test_clauses.csv", ROOT / "data" / "test_clauses.csv")
test = load(test_path)
syn = syn[~syn.clause_text.isin(test.clause_text)]

labels = sorted(syn.label.unique())
print(len(syn), "training rows,", len(labels), "labels (expect 13), device:", device, f"epochs={EPOCHS}, lr={LR}")
unknown = set(test.label) - set(labels)
assert not unknown, f"Fix these labels in test_clauses.csv: {unknown}"

train, val = train_test_split(syn, test_size=0.15, stratify=syn.label, random_state=SEED)
val_y = [labels.index(l) for l in val.label]

tok = AutoTokenizer.from_pretrained(NAME)
model = AutoModelForSequenceClassification.from_pretrained(NAME, num_labels=len(labels)).to(device)
opt = torch.optim.AdamW(model.parameters(), lr=LR)
enc = lambda t: tok(list(t), truncation=True, padding=True, max_length=MAX_LEN, return_tensors="pt")

best_dir = HERE / "best"
best = -1.0
best_epoch = -1
for epoch in range(EPOCHS):
    model.train()
    rows = train.sample(frac=1, random_state=epoch)
    for i in range(0, len(rows), BATCH_SIZE):
        b = rows.iloc[i:i+BATCH_SIZE]
        y = torch.tensor([labels.index(l) for l in b.label]).to(device)
        loss = model(**enc(b.clause_text).to(device), labels=y).loss
        loss.backward()
        opt.step()
        opt.zero_grad()
    model.eval()
    with torch.no_grad():
        pred = model(**enc(val.clause_text).to(device)).logits.argmax(1).cpu()
    score = f1_score(val_y, pred, average="macro")
    print(f"epoch {epoch} val F1 {score:.3f}")
    if score > best:
        best = score
        best_epoch = epoch
        model.save_pretrained(best_dir)

print(f"Best validation checkpoint: epoch {best_epoch} (val macro F1 = {best:.4f})")

model_dir = (ROOT / "model") if (ROOT / "src").exists() else (HERE / "model")
os.makedirs(model_dir, exist_ok=True)
model = AutoModelForSequenceClassification.from_pretrained(best_dir, attn_implementation="eager").eval()
model.config.return_dict = False
x = enc(["sample clause"])
full_onnx = str(model_dir / "full.onnx")
quant_onnx = str(model_dir / "model.onnx")
torch.onnx.export(
    model,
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
tok.backend_tokenizer.save(str(model_dir / "tokenizer.json"))
with open(model_dir / "labels.json", "w", encoding="utf-8") as f:
    json.dump(labels, f, indent=2)

# Verify PyTorch vs INT8 ONNX on validation holdout
sess = ort.InferenceSession(quant_onnx)
val_ort = []
for text in val.clause_text:
    e = tok(text, truncation=True, max_length=MAX_LEN, return_tensors="np")
    out = sess.run(None, {"input_ids": e["input_ids"], "attention_mask": e["attention_mask"]})[0]
    val_ort.append(labels[int(np.argmax(out))])
val_ort_f1 = f1_score(val.label, val_ort, average="macro")
print(f"Validation ONNX QInt8 macro F1: {val_ort_f1:.4f}")

# Final held-out report on REAL clauses (never used during training or model selection)
ours = []
for text in test.clause_text:
    e = tok(text, truncation=True, max_length=MAX_LEN, return_tensors="np")
    out = sess.run(None, {"input_ids": e["input_ids"], "attention_mask": e["attention_mask"]})[0]
    ours.append(labels[int(np.argmax(out))])
rules_pred = [f"{r['type']}|{r['risk']}" for r in map(classify, test.clause_text)]
for name, pred in [("KEYWORD RULES", rules_pred), ("DISTILBERT", ours)]:
    print("\n" + name)
    print(classification_report(test.label, pred, zero_division=0))
