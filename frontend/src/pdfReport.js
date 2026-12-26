import { jsPDF } from 'jspdf';

const RISK_COLORS = {
  high: { bg: [251, 228, 228], text: [155, 44, 44], label: 'High risk' },
  needs_review: { bg: [251, 240, 217], text: [138, 90, 16], label: 'Needs review' },
  check: { bg: [225, 237, 229], text: [24, 85, 61], label: 'Looks standard' },
  none: { bg: [239, 239, 234], text: [71, 85, 105], label: 'Other clause' },
};

const RISK_ORDER = { high: 0, needs_review: 1, check: 2, none: 3 };

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Generate and download a multi-page PDF report containing ALL analyzed clauses
 * (sorted high-risk first), summary counts, labels, tips, date, and legal disclaimer.
 */
export function downloadPdfReport({
  clauses = [],
  counts = {},
  askPrompts = {},
  topicsNotFound = [],
  extraRuleChecks = [],
  extraRuleDisclaimer = '',
  isDemo = false,
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 42;
  const contentW = pageW - marginX * 2;
  const footerReserve = 52;
  const maxY = pageH - footerReserve;

  const dateStr = new Date().toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Cover / Page 1 Header Band
  doc.setFillColor(19, 60, 45);
  doc.rect(0, 0, pageW, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('OpenClause', marginX, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(214, 230, 220);
  doc.text('Open every clause before you sign.', marginX, 56);
  doc.setFontSize(9.5);
  doc.text(`Report generated: ${dateStr}${isDemo ? '  |  Sample demo' : ''}`, pageW - marginX, 56, {
    align: 'right',
  });

  let y = 108;

  // Title & Summary Metrics
  doc.setTextColor(18, 38, 52);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Agreement Review Summary', marginX, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(78, 88, 91);
  doc.text(
    `Total clauses analyzed: ${clauses.length}  (High-risk clauses are listed first.)`,
    marginX,
    y
  );
  y += 14;

  const summaryItems = [
    { key: 'high', label: 'High risk', val: counts.high || 0 },
    { key: 'needs_review', label: 'Needs review', val: counts.needs_review || 0 },
    { key: 'check', label: 'Looks standard', val: counts.check || 0 },
    { key: 'none', label: 'Other clause', val: counts.none || 0 },
  ];
  const gap = 10;
  const tileW = (contentW - gap * 3) / 4;
  summaryItems.forEach((item, idx) => {
    const x = marginX + idx * (tileW + gap);
    const theme = RISK_COLORS[item.key];
    doc.setFillColor(...theme.bg);
    doc.roundedRect(x, y, tileW, 46, 5, 5, 'F');
    doc.setTextColor(...theme.text);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(pad2(item.val), x + 12, y + 23);
    doc.setFontSize(8.5);
    doc.text(item.label, x + 12, y + 37);
  });
  y += 62;

  // Legal Disclaimer Box
  doc.setFillColor(252, 244, 227);
  doc.setDrawColor(234, 219, 184);
  doc.roundedRect(marginX, y, contentW, 42, 4, 4, 'FD');
  doc.setTextColor(122, 79, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('Information only — not legal advice.', marginX + 10, y + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const discLines = doc.splitTextToSize(
    'Explanations may refer to unverified draft references and AI output can contain errors. Verify wording and applicable state tenancy law or consult a qualified lawyer before signing.',
    contentW - 20
  );
  doc.text(discLines, marginX + 10, y + 28);
  y += 58;

  if (Array.isArray(topicsNotFound) && topicsNotFound.length > 0) {
    const names = topicsNotFound.map((t) => t.label).join(', ');
    const noteLines = doc.splitTextToSize(
      `Not found in the text we read: ${names}. These topics may be omitted, worded differently, or outside the text submitted.`,
      contentW - 20
    );
    const boxH = 18 + noteLines.length * 11;
    doc.setFillColor(243, 242, 237);
    doc.setDrawColor(216, 221, 214);
    doc.roundedRect(marginX, y, contentW, boxH, 4, 4, 'FD');
    doc.setTextColor(18, 38, 52);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(noteLines, marginX + 10, y + 14);
    y += boxH + 14;
  }

  // Clause Cards (ALL clauses, sorted high-risk first, clean page breaks)
  const sorted = clauses
    .map((c, idx) => ({ ...c, _origIndex: idx + 1 }))
    .sort((a, b) => (RISK_ORDER[a.risk] ?? 9) - (RISK_ORDER[b.risk] ?? 9) || a._origIndex - b._origIndex);

  const ensureSpace = (neededHeight) => {
    if (y + neededHeight > maxY) {
      doc.addPage();
      y = 44;
    }
  };

  for (const clause of sorted) {
    const riskKey = RISK_COLORS[clause.risk] ? clause.risk : 'none';
    const theme = RISK_COLORS[riskKey];
    const confStr =
      typeof clause.confidence === 'number' ? ` · ${Math.round(clause.confidence * 100)}% confidence` : '';
    const quoteText = `"${clause.text || ''}"`;
    const explainText = (clause.tip || '').trim();
    const askText = askPrompts[clause.type] || askPrompts.Other || '';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    const quoteLines = doc.splitTextToSize(quoteText, contentW - 24);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    const explainLines = explainText ? doc.splitTextToSize(explainText, contentW - 24) : [];
    const askLines = askText ? doc.splitTextToSize(`What to ask for: ${askText}`, contentW - 24) : [];

    const lineH = 12;
    const cardH =
      34 +
      quoteLines.length * lineH +
      (explainLines.length ? 6 + explainLines.length * lineH : 0) +
      (askLines.length ? 6 + askLines.length * lineH : 0) +
      14;

    ensureSpace(Math.min(cardH, maxY - 44));

    // Card Background & Border
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(227, 224, 215);
    doc.roundedRect(marginX, y, contentW, cardH, 5, 5, 'FD');

    // Left risk accent bar
    doc.setFillColor(...theme.text);
    doc.rect(marginX, y + 6, 3, cardH - 12, 'F');

    // Header Row: Type + Clause # + Badge
    doc.setTextColor(18, 38, 52);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`${clause.type || 'Other'}  —  Clause ${pad2(clause._origIndex)}${confStr}`, marginX + 12, y + 18);

    // Badge pill on right
    doc.setFontSize(8);
    const badgeW = doc.getTextWidth(theme.label) + 14;
    const badgeX = marginX + contentW - badgeW - 10;
    doc.setFillColor(...theme.bg);
    doc.roundedRect(badgeX, y + 7, badgeW, 16, 4, 4, 'F');
    doc.setTextColor(...theme.text);
    doc.text(theme.label, badgeX + 7, y + 18);

    let cy = y + 34;

    // Quote
    doc.setTextColor(18, 38, 52);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(quoteLines, marginX + 12, cy);
    cy += quoteLines.length * lineH;

    // Explanation
    if (explainLines.length) {
      cy += 6;
      doc.setTextColor(78, 88, 91);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.text(explainLines, marginX + 12, cy);
      cy += explainLines.length * lineH;
    }

    // What to ask for
    if (askLines.length) {
      cy += 6;
      doc.setTextColor(19, 60, 45);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      doc.text(askLines, marginX + 12, cy);
    }

    y += cardH + 10;
  }

  // Phase 3: Basic heuristic rule checks (explicitly marked NOT model-tested)
  if (Array.isArray(extraRuleChecks) && extraRuleChecks.length > 0) {
    ensureSpace(88);
    y += 8;
    doc.setTextColor(18, 38, 52);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Additional Rule Checks (Not model-tested)', marginX, y);
    y += 13;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(110, 118, 120);
    const dLines = doc.splitTextToSize(
      extraRuleDisclaimer ||
        'Basic keyword checks for late fees, owner entry, and guest restrictions. Not model-tested.',
      contentW
    );
    doc.text(dLines, marginX, y);
    y += dLines.length * 11 + 8;

    for (const item of extraRuleChecks) {
      const isCaution = item.severity === 'caution';
      const accent = isCaution ? [154, 99, 0] : [71, 85, 105];
      const badgeBg = isCaution ? [248, 238, 216] : [239, 239, 234];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      const exLines = doc.splitTextToSize(`"${item.excerpt || ''}"`, contentW - 24);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const nLines = item.note ? doc.splitTextToSize(item.note, contentW - 24) : [];
      const aLines = item.ask_for ? doc.splitTextToSize(`What to ask for: ${item.ask_for}`, contentW - 24) : [];
      const cH = 32 + exLines.length * 11.5 + nLines.length * 11.5 + aLines.length * 11.5 + (nLines.length ? 5 : 0) + (aLines.length ? 5 : 0) + 12;

      ensureSpace(Math.min(cH, maxY - 44));
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(227, 224, 215);
      doc.roundedRect(marginX, y, contentW, cH, 5, 5, 'FD');
      doc.setFillColor(...accent);
      doc.rect(marginX, y + 6, 3, cH - 12, 'F');

      doc.setTextColor(18, 38, 52);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.8);
      doc.text(`${item.label} — Clause ${pad2(item.clause_number)}`, marginX + 12, y + 17);

      doc.setFontSize(7.5);
      const bText = 'Not model-tested';
      const bW = doc.getTextWidth(bText) + 12;
      doc.setFillColor(...badgeBg);
      doc.roundedRect(marginX + contentW - bW - 10, y + 7, bW, 14, 3, 3, 'F');
      doc.setTextColor(...accent);
      doc.text(bText, marginX + contentW - bW - 4, y + 17);

      let iy = y + 32;
      doc.setTextColor(18, 38, 52);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.text(exLines, marginX + 12, iy);
      iy += exLines.length * 11.5;

      if (nLines.length) {
        iy += 5;
        doc.setTextColor(78, 88, 91);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.4);
        doc.text(nLines, marginX + 12, iy);
        iy += nLines.length * 11.5;
      }

      if (aLines.length) {
        iy += 5;
        doc.setTextColor(19, 60, 45);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.3);
        doc.text(aLines, marginX + 12, iy);
      }
      y += cH + 8;
    }
  }

  // Footers with page numbers & disclaimer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(227, 224, 215);
    doc.line(marginX, pageH - 34, pageW - marginX, pageH - 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(110, 118, 120);
    doc.text(
      `OpenClause — Information only, not legal advice. Generated ${dateStr}.`,
      marginX,
      pageH - 20
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 20, { align: 'right' });
  }

  const fileDate = new Date().toISOString().slice(0, 10);
  doc.save(`openclause-report-${fileDate}.pdf`);
}
