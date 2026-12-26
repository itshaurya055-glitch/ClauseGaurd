import AuthModal from './AuthModal.jsx';
import ContactModal from './ContactModal.jsx';
import AskAgreementCard from './AskAgreementCard.jsx';
import { OpenClauseIcon } from './OpenClauseIcon.jsx';
import { downloadPdfReport } from './pdfReport.js';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Check,
  Upload,
  Lock,
  Eye,
  EyeOff,
  LogOut,
  ChevronDown,
  X,
  Zap,
  ArrowRight,
  ArrowLeft,
  Plus,
  Minus,
  Mail,
  Download,
} from 'lucide-react';

// ============================================================================
// DATA & CONSTANTS
// ============================================================================

const CLAUSES_DATA = [
  {
    id: 'deposit',
    title: 'Deposit',
    clauseNo: 'Clause 02',
    risk: 'High risk',
    riskLevel: 'high',
    quote: '“The deposit may be forfeited in full.”',
    note: 'The clause does not say which costs can be deducted or when you get the balance back.',
    askFor: 'Ask for a refund deadline and an itemised list of deductions with receipts.',
  },
  {
    id: 'lockin',
    title: 'Lock-in',
    clauseNo: 'Clause 05',
    risk: 'High risk',
    riskLevel: 'high',
    quote: '“Tenant owes rent for all remaining lock-in months after early exit.”',
    note: 'Leaving early could leave you owing several months of rent, even after moving out.',
    askFor: 'Ask for a capped early-exit charge and exceptions agreed in writing.',
  },
  {
    id: 'rent-increase',
    title: 'Rent Increase',
    clauseNo: 'Clause 06',
    risk: 'Review',
    riskLevel: 'review',
    quote: '“Rent may be revised at renewal.”',
    note: 'The amount of a future increase is not specified.',
    askFor: 'Ask for a written cap or fixed percentage and advance notice.',
  },
  {
    id: 'maintenance',
    title: 'Maintenance',
    clauseNo: 'Clause 08',
    risk: 'Review',
    riskLevel: 'review',
    quote: '“Tenant will bear all repair costs.”',
    note: 'The wording may include structural and major repairs.',
    askFor: 'Separate routine upkeep from structural or major repairs in writing.',
  },
  {
    id: 'notice',
    title: 'Notice Period',
    clauseNo: 'Clause 09',
    risk: 'Low risk',
    riskLevel: 'low',
    quote: "“Either party may give 30 days' written notice after lock-in.”",
    note: 'The notice period is stated and applies to both parties in this example.',
    askFor: 'Confirm the accepted notice method and when the notice period starts.',
  },
  {
    id: 'termination',
    title: 'Termination',
    clauseNo: 'Clause 10',
    risk: 'Low risk',
    riskLevel: 'low',
    quote: '“The party in breach has 15 days to remedy after written notice.”',
    note: 'The example gives a defined opportunity to fix a breach.',
    askFor: 'Ask for the notice process to be stated clearly and apply to both parties.',
  },
];

const CHECKLIST_ORDER = [
  { num: '01', name: 'Deposit' },
  { num: '02', name: 'Lock-in' },
  { num: '03', name: 'Notice Period' },
  { num: '04', name: 'Rent Increase' },
  { num: '05', name: 'Maintenance' },
  { num: '06', name: 'Termination' },
];

const DOCUMENT_CONTEXTS = {
  rent: {
    id: 'rent',
    label: 'Rent agreement',
    checklist: CHECKLIST_ORDER,
  },
  pg_hostel: {
    id: 'pg_hostel',
    label: 'PG & hostel rules',
    checklist: [
      { num: '01', name: 'Rent & Deposit' },
      { num: '02', name: 'Curfew & Visitors' },
      { num: '03', name: 'Notice Period' },
      { num: '04', name: 'Deductions & Fines' },
      { num: '05', name: 'Utilities & Meals' },
      { num: '06', name: 'House Rules & Exit' },
    ],
  },
  internship: {
    id: 'internship',
    label: 'Internship agreement',
    checklist: [
      { num: '01', name: 'Stipend & Schedule' },
      { num: '02', name: 'Duration & Hours' },
      { num: '03', name: 'IP & Confidentiality' },
      { num: '04', name: 'PPO / Conversion' },
      { num: '05', name: 'Notice & Exit' },
      { num: '06', name: 'Certificate Terms' },
    ],
  },
  job_offer: {
    id: 'job_offer',
    label: 'Job offer',
    checklist: [
      { num: '01', name: 'CTC & Compensation' },
      { num: '02', name: 'Notice Period' },
      { num: '03', name: 'Probation' },
      { num: '04', name: 'Non-Compete / NDA' },
      { num: '05', name: 'Bond / Clawback' },
      { num: '06', name: 'Termination' },
    ],
  },
  freelance: {
    id: 'freelance',
    label: 'Freelance contract',
    checklist: [
      { num: '01', name: 'Scope & Deliverables' },
      { num: '02', name: 'Payment Terms' },
      { num: '03', name: 'IP Ownership' },
      { num: '04', name: 'Revisions & Kill Fee' },
      { num: '05', name: 'Confidentiality' },
      { num: '06', name: 'Termination' },
    ],
  },
  loan: {
    id: 'loan',
    label: 'Loan agreement',
    checklist: [
      { num: '01', name: 'Interest Rate & APR' },
      { num: '02', name: 'Repayment Schedule' },
      { num: '03', name: 'Late Fees & Penalties' },
      { num: '04', name: 'Prepayment / Foreclosure' },
      { num: '05', name: 'Collateral / Guarantee' },
      { num: '06', name: 'Default & Recovery' },
    ],
  },
  insurance: {
    id: 'insurance',
    label: 'Insurance policy',
    checklist: [
      { num: '01', name: 'Coverage & Sum Insured' },
      { num: '02', name: 'Exclusions' },
      { num: '03', name: 'Waiting Period' },
      { num: '04', name: 'Deductible / Co-pay' },
      { num: '05', name: 'Claim Process' },
      { num: '06', name: 'Renewal & Cancellation' },
    ],
  },
};

const DOC_KEYWORDS = [
  ['pg_hostel', /\b(pg|paying guest|hostel|mess|curfew|warden|roommate|sharing room|tiffin|food charges|gate timing)\b/g],
  ['internship', /\b(intern|internship|stipend|ppo|pre-placement|academic credit|training period|mentor|certificate of completion)\b/g],
  ['job_offer', /\b(job offer|offer letter|employment|ctc|salary|probation|joining date|non-compete|clawback|service bond|designation|gratuity|pf)\b/g],
  ['freelance', /\b(freelanc|independent contractor|consultant|deliverables|milestone|scope of work|sow|retainer|kill fee|invoice|revisions|work for hire)\b/g],
  ['loan', /\b(loan|lender|borrower|emi|principal|interest rate|apr|foreclosure|prepayment|collateral|guarantor|default|disbursement|nbfc)\b/g],
  ['insurance', /\b(insurance|insurer|policyholder|sum insured|premium|deductible|co-pay|copay|waiting period|exclusions|claim|nominee|underwriting)\b/g],
  ['rent', /\b(rent|rental|lease|leave and license|landlord|tenant|licensor|licensee|security deposit|lock-in|evict|premises|flat)\b/g],
];

const detectDocumentContext = ({ fileName = '', text = '', isDemo = false } = {}) => {
  if (isDemo) return DOCUMENT_CONTEXTS.rent;
  const hay = `${fileName} ${text}`.toLowerCase();
  if (!hay.trim()) return DOCUMENT_CONTEXTS.rent;

  let bestId = 'rent';
  let bestScore = 0;
  for (const [id, regex] of DOC_KEYWORDS) {
    const matches = hay.match(regex);
    const score = matches ? matches.length : 0;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return DOCUMENT_CONTEXTS[bestId] || DOCUMENT_CONTEXTS.rent;
};

const SAMPLE_PASTE_TEXT = `1. The security deposit shall be forfeited if the tenant leaves early.

2. The landlord may increase the rent at any time at his discretion.

3. Either party may end this agreement with one month notice.`;

const MAX_PDF_BYTES = 3e6;

const RISK_LABELS = {
  high: 'High risk',
  needs_review: 'Needs review',
  check: 'Looks standard',
  none: 'Other clause',
};

const RISK_ORDER = {
  high: 0,
  needs_review: 1,
  check: 2,
  none: 3,
};

const SOURCE_NOTES = {
  llm: 'AI explanation (based on an unverified draft reference)',
  llm_failed: 'Standard checklist tip (AI summary unavailable)',
  fixed_tip: 'Standard checklist tip (AI draft did not pass review)',
  classifier: 'Standard checklist tip',
};

const ASK_PROMPTS = {
  Deposit: 'Ask for a refund deadline and an itemized list of allowed deductions with receipts.',
  'Lock-in': 'Ask for a capped early-exit charge and exceptions agreed in writing.',
  'Notice period': 'Confirm the accepted notice method, equal notice for both sides, and when the period starts.',
  'Rent increase': 'Ask for a written cap or fixed yearly percentage and advance notice before renewal.',
  Maintenance: 'Separate routine upkeep from structural or major repairs in writing.',
  Termination: 'Ask for written reasons, a defined notice process, and time to remedy a breach.',
  Other: 'Read this clause carefully and clarify any ambiguous timing, fees, or obligations before signing.',
};

const fileToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const parts = result.split(',');
      resolve(parts.length > 1 ? parts[1] : result);
    };
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });

const pad2 = (n) => String(n).padStart(2, '0');

const EMAIL_POINTS = {
  Deposit: 'Could we list allowed deductions with receipts and set a clear refund date?',
  'Lock-in': 'Could we cap the early-exit charge and note any exceptions in writing?',
  'Notice period': 'Could we keep the notice period equal for both sides and confirm how written notice is given?',
  'Rent increase': 'Could we set a fixed yearly cap and advance notice before any rent increase?',
  Maintenance: 'Could we clearly separate minor upkeep (tenant) from major or structural repairs (landlord)?',
  Termination: 'Could we require written notice, clear reasons, and time to fix any breach before termination?',
  Other: 'Could we clarify the exact wording, timing, and responsibilities here?',
};

const buildEmailDraft = (clauses) => {
  const flagged = clauses
    .map((c, idx) => ({ ...c, _num: idx + 1 }))
    .filter((c) => c.risk === 'high' || c.risk === 'needs_review')
    .sort((a, b) => (RISK_ORDER[a.risk] ?? 9) - (RISK_ORDER[b.risk] ?? 9) || a._num - b._num);

  if (flagged.length === 0) {
    return {
      subject: 'Subject: Rent agreement review',
      body: 'Hi [Landlord Name],\n\nThanks for sending the rent agreement. Everything looks fine on my end—I will read through it once more before signing.\n\nThanks,\n[Your Name]',
    };
  }

  // Group flagged clause numbers by type so the email stays short and avoids repeating lines.
  const groups = [];
  const byType = new Map();
  for (const c of flagged) {
    const type = c.type || 'Other';
    if (!byType.has(type)) {
      const entry = { type, nums: [] };
      byType.set(type, entry);
      groups.push(entry);
    }
    byType.get(type).nums.push(pad2(c._num));
  }

  const lines = [
    'Hi [Landlord Name],',
    '',
    'Thanks for sending the rent agreement. Before I sign, could we clarify a few points?',
    '',
  ];

  groups.forEach((g, i) => {
    const ref = g.nums.length === 1 ? `Clause ${g.nums[0]}` : `Clauses ${g.nums.join(', ')}`;
    const point = EMAIL_POINTS[g.type] || EMAIL_POINTS.Other;
    lines.push(`${i + 1}. ${g.type} (${ref}): ${point}`);
  });

  lines.push('');
  lines.push('Let me know what works for you so we can finalize.');
  lines.push('');
  lines.push('Thanks,');
  lines.push('[Your Name]');

  return {
    subject: 'Subject: A few questions on the rent agreement',
    body: lines.join('\n'),
  };
};

const DEFAULT_EMAIL_SUBJECT = 'Subject: A few rental agreement changes';
const DEFAULT_EMAIL_BODY = `Hi [Landlord],

Thanks for sending the agreement. Before signing, could we agree on a deposit refund deadline and itemized deductions? Could we also cap the early-exit charge and add exceptions to the lock-in clause?

Thanks,
[Your name]`;

const EXAMPLE_EMAIL_BODY = `Hi Ananya,

Thanks for sending the agreement. Before signing, could we agree on a deposit refund deadline and itemised deductions? Could we also cap the early-exit charge and add exceptions to the lock-in clause?

Thanks,
Riya`;

const CLAUSES_PER_PAGE = 10;

const RISK_CATEGORIES = [
  'Deposit',
  'Lock-in',
  'Notice period',
  'Rent increase',
  'Maintenance',
  'Termination',
];

const PRICING_PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '₹0',
    reports: '2 full reports',
    perReport: '₹0 per report',
    note: 'Up to 15,000 characters each',
    cta: 'Start free',
    featured: false,
  },
  {
    id: 'single',
    name: 'Single',
    price: '₹29',
    reports: '1 full report',
    perReport: '₹29 per report',
    note: 'One-time check, no expiry',
    cta: 'Buy Single',
    featured: false,
  },
  {
    id: 'student',
    name: 'Student pack',
    price: '₹79',
    reports: '4 full reports',
    perReport: '~₹20 per report',
    note: 'Great for roommates & flat hunts',
    cta: 'Get Student pack',
    featured: true,
    badge: 'Most popular',
  },
  {
    id: 'broker',
    name: 'Broker / PG pack',
    price: '₹199',
    reports: '15 full reports',
    perReport: '~₹13 per report',
    note: 'For brokers, PGs & repeat checks',
    cta: 'Get Broker pack',
    featured: false,
  },
];

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

/**
 * Full-viewport ambient fluid water canvas:
 * - Renders gentle, translucent sage/evergreen caustic light waves that flow slowly
 * - Smoothly trails the user's cursor with a soft liquid halo
 * - Spawns delicate expanding concentric ripple rings on cursor glide and clicks
 * - Cleanly pauses and clears when reduced motion is active
 */
function WaterFlowCanvas({ isReducedMotion }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = null;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    if (isReducedMotion) {
      ctx.clearRect(0, 0, width, height);
      return () => {
        window.removeEventListener('resize', resize);
      };
    }

    const pointer = {
      x: width * 0.5,
      y: height * 0.35,
      tx: width * 0.5,
      ty: height * 0.35,
      active: false,
      lastRippleTime: 0,
    };

    const ripples = [];

    const spawnRipple = (x, y, maxRadius = 110, speed = 1.6, alpha = 0.24) => {
      if (ripples.length > 26) ripples.shift();
      ripples.push({ x, y, r: 4, maxRadius, speed, alpha });
    };

    const handleMove = (e) => {
      pointer.tx = e.clientX;
      pointer.ty = e.clientY;
      pointer.active = true;
      const now = performance.now();
      if (now - pointer.lastRippleTime > 120) {
        pointer.lastRippleTime = now;
        spawnRipple(e.clientX, e.clientY, 85 + Math.random() * 45, 1.35 + Math.random() * 0.5, 0.16);
      }
    };

    const handleDown = (e) => {
      spawnRipple(e.clientX, e.clientY, 150, 2.2, 0.26);
      setTimeout(() => spawnRipple(e.clientX, e.clientY, 110, 1.7, 0.18), 90);
    };

    const handleLeave = () => {
      pointer.active = false;
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerdown', handleDown, { passive: true });
    window.addEventListener('pointerleave', handleLeave);

    let time = 0;

    const render = () => {
      time += 0.008;
      // Smooth liquid lerp for cursor halo
      pointer.x += (pointer.tx - pointer.x) * 0.065;
      pointer.y += (pointer.ty - pointer.y) * 0.065;

      ctx.clearRect(0, 0, width, height);

      // Ambient drifting sage/cream caustic pools
      const blobs = [
        {
          x: width * (0.2 + 0.08 * Math.sin(time * 0.9)),
          y: height * (0.25 + 0.07 * Math.cos(time * 0.7)),
          r: Math.max(width, height) * 0.36,
          color: 'rgba(199, 219, 206, 0.22)',
        },
        {
          x: width * (0.82 + 0.07 * Math.cos(time * 0.8)),
          y: height * (0.55 + 0.09 * Math.sin(time * 0.6)),
          r: Math.max(width, height) * 0.4,
          color: 'rgba(220, 232, 224, 0.26)',
        },
        {
          x: width * (0.5 + 0.1 * Math.sin(time * 0.5)),
          y: height * (0.85 + 0.05 * Math.cos(time * 1.1)),
          r: Math.max(width, height) * 0.32,
          color: 'rgba(19, 60, 45, 0.045)',
        },
      ];

      blobs.forEach((b) => {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0, b.color);
        g.addColorStop(1, 'rgba(249, 248, 244, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Soft cursor-following liquid halo
      if (pointer.active) {
        const haloR = 230;
        const hg = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, haloR);
        hg.addColorStop(0, 'rgba(19, 60, 45, 0.065)');
        hg.addColorStop(0.45, 'rgba(205, 224, 211, 0.14)');
        hg.addColorStop(1, 'rgba(249, 248, 244, 0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Expanding concentric water ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += rp.speed;
        const progress = rp.r / rp.maxRadius;
        if (progress >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        const opacity = rp.alpha * (1 - progress) * (1 - progress);
        ctx.strokeStyle = `rgba(19, 60, 45, ${opacity.toFixed(4)})`;
        ctx.lineWidth = 1.25 - progress * 0.65;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();

        // Inner delicate secondary ring
        if (rp.r > 18) {
          ctx.strokeStyle = `rgba(116, 158, 134, ${(opacity * 0.55).toFixed(4)})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, rp.r * 0.68, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('pointerleave', handleLeave);
    };
  }, [isReducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none"
    />
  );
}

/**
 * Brand logo mark with document-checkmark inline SVG
 */
function BrandLogo({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 focus:outline-none group"
      aria-label="OpenClause Home"
    >
      <OpenClauseIcon
        size={34}
        className="shrink-0 rounded-[8px] shadow-sm transition-transform group-hover:scale-[1.03]"
      />
      <span className="font-serif text-[21px] font-medium tracking-tight text-[#122634]">
        OpenClause
      </span>
    </button>
  );
}

/**
 * Persistent Top Header with Auth Controls & User Dropdown
 */
function Header({
  currentUser,
  onHome,
  onOpenAuth,
  onSignOut,
  dropdownOpen,
  setDropdownOpen,
}) {
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [setDropdownOpen]);

  const getInitials = (name) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  };

  const getFirstName = (name) => name.trim().split(/\s+/)[0];

  return (
    <header className="w-full border-b border-[#E5E4DE] bg-[#F9F8F4]">
      <div className="max-w-[1180px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <BrandLogo onClick={onHome} />

        <div className="flex items-center gap-4 sm:gap-5">
          <span className="hidden md:inline-block font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium">
            CLAUSE-BY-CLAUSE REVIEW / INDIA
          </span>

          {!currentUser ? (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="text-[13px] font-medium text-[#4E585B] hover:text-[#122634] px-2 py-1.5 transition-colors focus:outline-none"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="text-[13px] font-medium text-[#133C2D] bg-white hover:bg-[#EDF3EF] border border-[#D8DDD6] px-3.5 py-1.5 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all focus:outline-none"
              >
                Sign up
              </button>
            </div>
          ) : (
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDropdownOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-2 bg-white hover:bg-[#EDF3EF] border border-[#D8DDD6] pl-1.5 pr-3 py-1 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all focus:outline-none"
              >
                <span className="w-6 h-6 rounded-full bg-[#133C2D] text-white text-[11px] font-semibold flex items-center justify-center">
                  {getInitials(currentUser.fullName)}
                </span>
                <span className="text-[13px] font-medium text-[#122634]">
                  {getFirstName(currentUser.fullName)}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#6E7678]" />
              </button>

              {dropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#F9F8F4] border border-[#D8DDD6] rounded-[10px] shadow-[0_12px_30px_-8px_rgba(18,38,52,0.16)] py-2 z-50">
                  <div className="px-4 py-2 border-b border-[#E5E4DE]">
                    <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#6E7678]">
                      Signed in as
                    </p>
                    <p className="text-[12.5px] font-medium text-[#122634] truncate mt-0.5">
                      {currentUser.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="w-full text-left px-4 py-2 text-[13px] font-medium text-[#9E2A2B] hover:bg-[#FDF2F1] transition-colors flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/**
 * Persistent 4-step progress stepper bar
 */
function Stepper({ currentStep, onSelectStep, isReducedMotion }) {
  const steps = [
    { id: 1, label: 'Intro', clickable: true },
    { id: 2, label: 'Upload', clickable: true },
    { id: 3, label: 'Checking', clickable: false },
    { id: 4, label: 'Results', clickable: false },
  ];

  return (
    <nav aria-label="Progress" className="w-full bg-[#F9F8F4] pt-4 pb-2">
      <div className="max-w-[1180px] mx-auto px-5 sm:px-8 flex items-start justify-between gap-4">
        <div className="flex items-center gap-4 sm:gap-7 overflow-x-auto pb-1">
          {steps.map((step) => {
            const isActive = currentStep === step.id;
            const isDone = currentStep > step.id;
            const trackClass = `w-full h-[2px] mb-2 transition-colors duration-200 ${
              isActive ? 'bg-[#133C2D]' : isDone ? 'bg-[#133C2D]/45' : 'bg-[#D8D8D2]'
            }`;
            const labelClass = `text-[12px] sm:text-[13px] transition-colors duration-200 ${
              isActive
                ? 'font-semibold text-[#133C2D]'
                : isDone
                ? 'font-medium text-[#35594B]'
                : 'font-medium text-[#6E7678]'
            }`;

            if (!step.clickable) {
              return (
                <div
                  key={step.id}
                  aria-current={isActive ? 'step' : undefined}
                  className="flex flex-col items-start min-w-[68px] sm:min-w-[96px] cursor-default select-none"
                >
                  <span className={trackClass} />
                  <span className={labelClass}>{step.label}</span>
                </div>
              );
            }

            return (
              <button
                key={step.id}
                type="button"
                aria-current={isActive ? 'step' : undefined}
                onClick={() => onSelectStep(step.id)}
                className="flex flex-col items-start min-w-[68px] sm:min-w-[96px] focus:outline-none group cursor-pointer"
              >
                <span className={trackClass} />
                <span className={`${labelClass} group-hover:text-[#122634]`}>
                  {step.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4 pt-2">
          {isReducedMotion && (
            <span className="text-[12px] font-medium text-[#6E7678]">
              Reduced motion
            </span>
          )}
          <div className="font-mono text-[11px] sm:text-[12px] text-[#6E7678] whitespace-nowrap">
            Step 0{currentStep} / 04
          </div>
        </div>
      </div>
    </nav>
  );
}

/**
 * Interactive 3D Frosted Vellum Stamp Paper Specimen Card
 */
function StampSpecimenCard({ isReducedMotion }) {
  const [unfolded, setUnfolded] = useState(false);
  const [tilt, setTilt] = useState({ x: 0, y: 0, gx: 30, gy: 20, go: 0.35, resetting: true });

  const handleMouseEnter = () => {
    if (isReducedMotion) return;
    setTilt((prev) => ({ ...prev, resetting: false }));
  };

  const handleMouseMove = (e) => {
    if (isReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const maxTilt = 11;
    setTilt({
      x: (0.5 - py) * 2 * maxTilt,
      y: (px - 0.5) * 2 * maxTilt,
      gx: px * 100,
      gy: py * 100,
      go: 0.85,
      resetting: false,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ x: 0, y: 0, gx: 30, gy: 20, go: 0.35, resetting: true });
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="sage-paper-bg relative rounded-[14px] border border-white/70 p-6 sm:p-8 min-h-[430px] sm:min-h-[490px] flex flex-col justify-between overflow-hidden"
    >
      <div className="relative z-10 font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/70 font-medium">
        OPENCLAUSE &nbsp;/&nbsp; DOCUMENT STUDY
      </div>

      {/* 3D Stage */}
      <div className="specimen-stage relative flex items-center justify-center my-6 sm:my-8">
        <div
          className={`specimen-3d-rig ${tilt.resetting ? 'is-resetting' : ''}`}
          style={{
            '--tilt-x': `${tilt.x.toFixed(2)}deg`,
            '--tilt-y': `${tilt.y.toFixed(2)}deg`,
          }}
        >
          {/* Deepest frosted vellum card */}
          <div
            aria-hidden="true"
            className={`specimen-vellum-card ${unfolded ? 'unfolded' : ''}`}
          />

          {/* Back paper sheet stack */}
          <div
            className={`specimen-back-sheet ${
              unfolded ? 'unfolded' : ''
            } absolute w-[240px] sm:w-[275px] h-[305px] sm:h-[345px] border border-[#DDD8CC]/80 rounded-[3px] shadow-md`}
          />

          {/* Front ₹100 Stamp Paper Sheet */}
          <div
            className={`specimen-wrapper ${
              unfolded ? 'unfolded' : ''
            } relative z-10 w-[250px] sm:w-[285px] border border-[#DCD7CA]/90 rounded-[3px] p-3 sm:p-4 select-none`}
          >
            {/* Dynamic specular sheen */}
            <div
              aria-hidden="true"
              className="specimen-sheen"
              style={{
                '--glare-x': `${tilt.gx.toFixed(1)}%`,
                '--glare-y': `${tilt.gy.toFixed(1)}%`,
                '--glare-opacity': tilt.go,
              }}
            />

            <svg
              viewBox="0 0 260 320"
              className="w-full h-auto"
              xmlns="http://www.w3.org/2000/svg"
              role="img"
              aria-label="Illustrative specimen of an Indian Non-Judicial 100 Rupee rental agreement stamp paper"
            >
              <rect x="4" y="4" width="252" height="108" fill="#E6F0E8" stroke="#2D6A4F" strokeWidth="1.2" />
              <rect x="8" y="8" width="244" height="100" fill="none" stroke="#2D6A4F" strokeWidth="0.6" strokeDasharray="2 1" />

              <text x="130" y="24" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fontWeight="600" letterSpacing="1.4" fill="#133C2D">
                INDIA · NON JUDICIAL
              </text>

              {/* Left Guilloche Rosette */}
              <g transform="translate(46, 62)">
                <circle cx="0" cy="0" r="24" fill="none" stroke="#1D5E3A" strokeWidth="0.7" opacity="0.6" />
                <circle cx="0" cy="0" r="20" fill="none" stroke="#1D5E3A" strokeWidth="1.1" strokeDasharray="2 1.5" />
                <circle cx="0" cy="0" r="15" fill="none" stroke="#1D5E3A" strokeWidth="0.8" />
                <circle cx="0" cy="0" r="10" fill="#1D5E3A" fillOpacity="0.12" stroke="#1D5E3A" strokeWidth="0.6" />
              </g>

              <text x="130" y="69" textAnchor="middle" fontFamily="Newsreader, Georgia, serif" fontSize="28" fontWeight="600" fill="#133C2D">
                ₹ 100
              </text>

              {/* Right Guilloche Rosette */}
              <g transform="translate(214, 62)">
                <circle cx="0" cy="0" r="24" fill="none" stroke="#1D5E3A" strokeWidth="0.7" opacity="0.6" />
                <circle cx="0" cy="0" r="20" fill="none" stroke="#1D5E3A" strokeWidth="1.1" strokeDasharray="2 1.5" />
                <circle cx="0" cy="0" r="15" fill="none" stroke="#1D5E3A" strokeWidth="0.8" />
                <circle cx="0" cy="0" r="10" fill="#1D5E3A" fillOpacity="0.12" stroke="#1D5E3A" strokeWidth="0.6" />
              </g>

              <text x="130" y="99" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontSize="6.8" letterSpacing="1" fill="#2D6A4F">
                ILLUSTRATIVE SPECIMEN
              </text>

              <text x="12" y="140" fontFamily="Newsreader, Georgia, serif" fontSize="21" fontWeight="500" fill="#122634">
                Rental Agreement
              </text>
              <text x="12" y="155" fontFamily="JetBrains Mono, monospace" fontSize="6.5" letterSpacing="0.8" fill="#6E7678">
                RESIDENTIAL PREMISES / SAMPLE
              </text>

              <line x1="12" y1="168" x2="244" y2="168" stroke="#D5D2C7" strokeWidth="1.4" />
              <line x1="12" y1="176" x2="218" y2="176" stroke="#E2DFD6" strokeWidth="1.2" />

              {/* Clause 02 Coral Strip */}
              <rect x="8" y="187" width="244" height="19" rx="2" fill="#F2B6B4" fillOpacity="0.82" />
              <text x="15" y="200" fontFamily="JetBrains Mono, monospace" fontSize="7.5" fontWeight="600" fill="#7B1E20">
                02
              </text>
              <text x="34" y="200" fontFamily="JetBrains Mono, monospace" fontSize="7.5" fontWeight="500" letterSpacing="0.4" fill="#5A1517">
                DEPOSIT MAY BE FORFEITED
              </text>

              <line x1="12" y1="218" x2="236" y2="218" stroke="#E2DFD6" strokeWidth="1.2" />
              <line x1="12" y1="226" x2="195" y2="226" stroke="#E2DFD6" strokeWidth="1.2" />

              {/* Clause 05 Coral Strip */}
              <rect x="8" y="236" width="244" height="19" rx="2" fill="#F2B6B4" fillOpacity="0.82" />
              <text x="15" y="249" fontFamily="JetBrains Mono, monospace" fontSize="7.5" fontWeight="600" fill="#7B1E20">
                05
              </text>
              <text x="34" y="249" fontFamily="JetBrains Mono, monospace" fontSize="7.5" fontWeight="500" letterSpacing="0.4" fill="#5A1517">
                NO EXIT DURING LOCK-IN
              </text>

              <text x="12" y="305" fontFamily="JetBrains Mono, monospace" fontSize="6.4" letterSpacing="0.6" fill="#6E7678">
                TENANT SIGNATURE
              </text>
              <text x="244" y="305" textAnchor="end" fontFamily="JetBrains Mono, monospace" fontSize="6.4" letterSpacing="0.6" fill="#6E7678">
                SAMPLE / 01
              </text>
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Step 01: Intro / Home Page
 */
function IntroStep({ onNext, onTryDemo, isAnalyzing, isReducedMotion, onToggleReducedMotion, onSelectPlan }) {
  return (
    <section className="step-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Hero Copy */}
        <div className="lg:col-span-6 space-y-6">
          <p className="font-mono text-[11px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium">
            THE PRE-SIGNING AGREEMENT CHECK
          </p>

          <h1 className="font-serif text-[48px] sm:text-[62px] lg:text-[68px] leading-[1.04] tracking-[-0.025em] text-[#122634] font-normal">
            Read the fine print.
            <br />
            <span className="italic text-[#133C2D]">Then sign.</span>
          </h1>

          <p className="text-[16px] sm:text-[17px] leading-[1.6] text-[#4E585B] max-w-[440px]">
            Open every clause before you sign. Spot clauses worth discussing in an Indian residential rental agreement.
          </p>

          <div className="pt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onNext}
              className="btn-primary-hover inline-flex items-center gap-2.5 bg-[#133C2D] text-white text-[14px] font-medium px-6 py-3 rounded-[6px] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#133C2D]/40"
            >
              <span>Check My Agreement</span>
              <ArrowRight className="w-4 h-4 arrow-nudge" />
            </button>

            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onTryDemo}
              className="btn-secondary-hover inline-flex items-center gap-2 bg-white text-[#133C2D] text-[14px] font-medium px-5 py-3 rounded-[6px] border border-[#CFE0D4] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none disabled:opacity-65"
            >
              <span>Try sample agreement</span>
            </button>
          </div>
        </div>

        {/* Right 3D Specimen Card */}
        <div className="lg:col-span-6">
          <StampSpecimenCard isReducedMotion={isReducedMotion} />
        </div>
      </div>

      {/* SECTION 1: HOW OPENCLAUSE WORKS */}
      <div id="how-it-works" className="mt-20 sm:mt-28 pt-14 border-t border-[#E5E4DE]/80">
        <div className="text-center max-w-[640px] mx-auto mb-12">
          <h2 className="font-serif text-[36px] sm:text-[46px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal">
            How <span className="italic text-[#133C2D]">OpenClause</span> works
          </h2>
          <p className="mt-3 text-[15px] sm:text-[16px] text-[#4E585B] leading-[1.6]">
            From raw rental clauses to clear tenant-friendly questions in seconds.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
          {[
            {
              step: 'STEP – 01',
              num: '1',
              title: 'Upload or paste',
              body: 'Paste clauses directly or upload a text PDF under 3 MB. Remove names, addresses, phone numbers, and ID numbers first.',
            },
            {
              step: 'STEP – 02',
              num: '2',
              title: 'Hybrid AI review',
              body: 'Fine-tuned DistilBERT classifies each clause, backed by keyword safety checks and a critic step grounded in draft references.',
            },
            {
              step: 'STEP – 03',
              num: '3',
              title: 'Negotiate clearly',
              body: 'Filter high-risk and needs-review items, then generate an editable, polite negotiation email to copy and send.',
            },
          ].map((card) => (
            <div
              key={card.num}
              className="editorial-lift relative overflow-hidden bg-white border border-[#E5E4DE] rounded-[14px] p-6 sm:p-7 min-h-[225px] flex flex-col justify-between shadow-[0_1px_3px_rgba(0,0,0,0.02)]"
            >
              <span className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/75 font-medium">
                {card.step}
              </span>
              <div className="relative z-10 mt-10">
                <h3 className="text-[20px] font-semibold text-[#122634] tracking-[-0.01em] mb-2">
                  {card.title}
                </h3>
                <p className="text-[13.5px] leading-[1.6] text-[#4E585B]">{card.body}</p>
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none select-none absolute -bottom-6 right-3 font-serif text-[128px] leading-none font-semibold text-[#E3EBE6]"
              >
                {card.num}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION 2: FOCUSED ON THE CLAUSES THAT COST THE MOST */}
      <div id="features" className="mt-20 sm:mt-28 pb-6">
        <div className="text-center max-w-[680px] mx-auto mb-12">
          <h2 className="font-serif text-[36px] sm:text-[46px] leading-[1.08] tracking-[-0.02em] text-[#122634] font-normal">
            Focused on the clauses{' '}
            <span className="italic text-[#133C2D]">
              that
              <br className="hidden sm:inline" /> cost the most
            </span>
          </h2>
          <p className="mt-3 text-[15px] sm:text-[16px] text-[#4E585B] leading-[1.6]">
            Designed around real pain points in Indian residential rent agreements.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[28%_44%_28%] gap-5 items-stretch">
          {/* Col 1 stacked */}
          <div className="flex flex-col gap-5">
            <div className="editorial-lift flex-1 bg-white border border-[#E5E4DE] rounded-[14px] p-6 flex flex-col justify-between shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
              <div className="font-mono text-[13px] font-semibold text-[#133C2D]/85 mb-8">
                95%
              </div>
              <div>
                <h3 className="text-[19px] font-semibold text-[#122634] tracking-[-0.01em] mb-2">
                  95% Confidence check
                </h3>
                <p className="text-[13.5px] leading-[1.6] text-[#4E585B]">
                  Low-confidence results and some rule disagreements are marked{' '}
                  <strong className="font-semibold text-[#122634]">Needs review</strong>.
                </p>
              </div>
            </div>

            <div className="editorial-lift flex-1 bg-[#0F2A20] border border-[#1E4335] rounded-[14px] p-6 flex flex-col justify-between text-[#F9F8F4] shadow-sm">
              <div className="w-8 h-8 rounded-full border border-[#8CB59E]/40 flex items-center justify-center text-[#A9CEB8] mb-8">
                <Check className="w-4 h-4" strokeWidth={2.2} />
              </div>
              <div>
                <h3 className="text-[19px] font-semibold text-[#F9F8F4] tracking-[-0.01em] mb-2">
                  Checked explanations
                </h3>
                <p className="text-[13.5px] leading-[1.6] text-[#C6D8CE]">
                  A second AI step checks explanations against draft references. It can be wrong.
                </p>
              </div>
            </div>
          </div>

          {/* Col 2 featured card */}
          <div className="editorial-lift bento-center-gradient border border-[#0F3326] rounded-[14px] p-6 sm:p-8 flex flex-col justify-between min-h-[380px] shadow-[0_8px_24px_-12px_rgba(19,60,45,0.28)]">
            <div className="font-serif text-[36px] sm:text-[42px] leading-none font-medium text-white tracking-[-0.02em]">
              6 clause types
            </div>

            <div className="mt-16">
              <h3 className="text-[20px] font-semibold text-white tracking-[-0.01em] mb-2">
                6 clause types
              </h3>
              <p className="text-[13.5px] leading-[1.6] text-[#E6F1EA] mb-4">
                We check for deposit, lock-in, notice period, rent increase, maintenance and
                termination. Others are not assessed.
              </p>

              <div className="flex flex-wrap gap-2 mb-6">
                {RISK_CATEGORIES.map((chip) => (
                  <span
                    key={chip}
                    className="px-3 py-1.5 rounded-full bg-white/95 hover:bg-white border border-white/60 text-[12px] font-medium text-[#133C2D] transition-colors cursor-default"
                  >
                    {chip}
                  </span>
                ))}
              </div>

              <button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-2 bg-white hover:bg-[#EDF3EF] text-[#133C2D] text-[13.5px] font-semibold px-5 py-2.5 rounded-full shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-white/60"
              >
                <span>Check clauses now</span>
              </button>
            </div>
          </div>

          {/* Col 3 Draft an email card */}
          <div className="editorial-lift bg-[#EDF3EF] border border-[#D5DBD6] rounded-[14px] p-6 sm:p-8 flex flex-col items-center justify-center text-center min-h-[300px] shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
            <div className="w-14 h-14 rounded-2xl bg-white/75 border border-[#CFE0D4] flex items-center justify-center text-[#133C2D] mb-5 shadow-sm">
              <Zap className="w-7 h-7 fill-current" />
            </div>
            <h3 className="text-[22px] font-semibold text-[#122634] tracking-[-0.01em] mb-2">
              Draft an email
            </h3>
            <p className="text-[13.5px] leading-[1.6] text-[#4E585B] max-w-[230px]">
              Turn flagged clauses into a polite email you can edit before sending.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 3: TRANSPARENT PRICING */}
      <div id="pricing" className="mt-20 sm:mt-28 pt-14 border-t border-[#E5E4DE]/80 pb-6">
        <div className="text-center max-w-[680px] mx-auto mb-12">
          <p className="font-mono text-[11px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-3">
            TRANSPARENT PRICING
          </p>
          <h2 className="font-serif text-[36px] sm:text-[46px] leading-[1.08] tracking-[-0.02em] text-[#122634] font-normal">
            One-time packs. <span className="italic text-[#133C2D]">No subscriptions.</span>
          </h2>
          <p className="mt-3 text-[15px] sm:text-[16px] text-[#4E585B] leading-[1.6]">
            Most tenants need only one or two checks. Start with 2 free full reports (up to 15,000
            characters each) — buy a pack only when you need more.
          </p>
        </div>

        {/* 4-Column Pricing Card Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
          {PRICING_PLANS.map((plan) => (
            <div
              key={plan.id}
              className={`editorial-lift flex flex-col justify-between rounded-2xl p-6 transition-colors ${
                plan.featured
                  ? 'bg-[#EDF3EF]/75 border-2 border-[#133C2D] shadow-[0_10px_28px_-14px_rgba(19,60,45,0.28)]'
                  : 'bg-white border border-[#E5E4DE] shadow-[0_1px_3px_rgba(0,0,0,0.02)]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4 min-h-[24px]">
                  <h3 className="text-[16px] font-semibold text-[#122634]">{plan.name}</h3>
                  {plan.badge && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#133C2D] text-white font-mono text-[10px] tracking-[0.06em] uppercase">
                      {plan.badge}
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1.5 mb-2">
                  <span className="font-serif text-[40px] leading-none font-medium text-[#122634] tracking-[-0.02em]">
                    {plan.price}
                  </span>
                  <span className="text-[12.5px] text-[#6E7678]">one-time</span>
                </div>

                <p className="text-[14px] font-semibold text-[#133C2D]">{plan.reports}</p>
                <p className="font-mono text-[11.5px] text-[#6E7678] mt-0.5">{plan.perReport}</p>

                <div className="my-5 h-px bg-[#E5E4DE]/80" />

                <p className="text-[13px] leading-[1.55] text-[#4E585B]">{plan.note}</p>
              </div>

              <button
                type="button"
                onClick={() => onSelectPlan(plan)}
                className={`mt-6 w-full inline-flex items-center justify-center gap-2 text-[13.5px] font-medium py-2.5 px-4 rounded-[7px] shadow-sm focus:outline-none ${
                  plan.featured || plan.id === 'free'
                    ? 'btn-primary-hover bg-[#133C2D] text-white'
                    : 'btn-secondary-hover bg-white text-[#122634] border border-[#D8DDD6]'
                }`}
              >
                <span>{plan.cta}</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Step 02: Upload / Paste Agreement
 */
function UploadStep({
  tab,
  setTab,
  selectedFile,
  onSelectFile,
  pastedText,
  setPastedText,
  uploadError,
  setUploadError,
  isAnalyzing,
  currentUser,
  onOpenAuth,
  onBack,
  onCheck,
  onTryDemo,
}) {
  const fileInputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);

  const handleFilePicked = (file) => {
    setUploadError('');
    if (!file) {
      onSelectFile(null);
      return;
    }
    const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
    if (!isPdf) {
      onSelectFile(null);
      setUploadError('File not accepted. Choose a text PDF under 3 MB.');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      onSelectFile(null);
      setUploadError('Choose a PDF under 3 MB.');
      return;
    }
    onSelectFile(file);
    setTab('pdf');
  };

  const handleClearFile = () => {
    if (fileInputRef.current) fileInputRef.current.value = '';
    onSelectFile(null);
    setUploadError('');
  };

  const hasPdf = !!selectedFile;
  const hasText = pastedText.trim().length > 0;
  const isReady = hasPdf || hasText;

  return (
    <section className="step-enter">
      <div className="mb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-2">
            02 / SOURCE
          </p>
          <h2 className="font-serif text-[38px] sm:text-[46px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal mb-2">
            Add your agreement
          </h2>
          <p className="text-[15px] text-[#4E585B]">
            Currently supports residential rent agreements. Upload a text PDF (up to 3 MB) or paste clause text to check deposit, lock-in, notice, rent-increase, maintenance, and termination terms.
          </p>
        </div>

        <span className="inline-flex items-center self-start sm:self-auto px-3 py-1.5 rounded-full bg-[#EDF3EF] border border-[#CFE0D4] font-mono text-[11px] font-medium text-[#133C2D] whitespace-nowrap">
          Text PDF up to 3 MB · Up to 30 clauses
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-[#E5E4DE] rounded-[10px] p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          {/* Segmented Tabs */}
          <div className="grid grid-cols-2 p-1 bg-[#F3F2ED] rounded-[7px] mb-5 border border-[#E5E4DE]/70">
            <button
              type="button"
              onClick={() => {
                setTab('pdf');
                setUploadError('');
              }}
              className={`py-2.5 text-[13px] font-medium rounded-[5px] transition-all focus:outline-none ${
                tab === 'pdf'
                  ? 'bg-[#133C2D] text-white shadow-sm'
                  : 'text-[#4E585B] hover:text-[#122634]'
              }`}
            >
              PDF upload
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('paste');
                setUploadError('');
              }}
              className={`py-2.5 text-[13px] font-medium rounded-[5px] transition-all focus:outline-none ${
                tab === 'paste'
                  ? 'bg-[#133C2D] text-white shadow-sm'
                  : 'text-[#4E585B] hover:text-[#122634]'
              }`}
            >
              Paste text
            </button>
          </div>

          <input
            ref={fileInputRef}
            id="file"
            type="file"
            accept=".pdf,application/pdf"
            aria-label="Rent agreement PDF"
            className="sr-only"
            onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
          />

          <div className={tab === 'pdf' ? 'block' : 'hidden'}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFilePicked(e.dataTransfer?.files?.[0] || null);
              }}
              className={`dropzone-hover rounded-[8px] border border-dashed px-6 py-9 text-center flex flex-col items-center justify-center min-h-[210px] transition-colors ${
                dragOver
                  ? 'border-[#133C2D] bg-[#DCE9E1]'
                  : 'border-[#A6BFAE] bg-[#E5EEE8]/65'
              }`}
            >
              {!selectedFile ? (
                <div className="flex flex-col items-center">
                  <div className="w-10 h-10 rounded-full bg-white border border-[#C8DACD] flex items-center justify-center text-[#133C2D] mb-3 shadow-sm">
                    <Upload className="w-5 h-5" strokeWidth={1.8} />
                  </div>
                  <p className="text-[14px] font-semibold text-[#122634]">Drop a PDF here</p>
                  <p className="text-[12px] text-[#6E7678] mt-1 mb-4">Text PDF only · Up to 3 MB</p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-secondary-hover bg-white text-[#122634] text-[13px] font-medium px-5 py-2 rounded-[6px] border border-[#E5E4DE] shadow-sm focus:outline-none"
                  >
                    Browse PDF
                  </button>
                </div>
              ) : (
                <div className="w-full text-left bg-[#E5EEE8]/50 border border-[#C8DFCE] rounded-[8px] p-4">
                  <div className="flex items-center gap-2 text-[#1D5E3A] font-semibold text-[13.5px]">
                    <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                    <span className="text-[#122634] truncate">{selectedFile.name}</span>
                  </div>
                  <p className="text-[12px] text-[#1D5E3A] mt-1 mb-3">
                    Accepted: PDF · {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                  </p>
                  <button
                    id="clear-file"
                    type="button"
                    onClick={handleClearFile}
                    className="bg-white hover:bg-[#F7F6F2] text-[#122634] text-[12.5px] font-medium px-3.5 py-1.5 rounded-[6px] border border-[#E5E4DE] shadow-sm transition-colors"
                  >
                    Clear PDF
                  </button>
                </div>
              )}
              {!selectedFile && (
                <button
                  id="clear-file"
                  type="button"
                  onClick={handleClearFile}
                  className="hidden"
                >
                  Clear PDF
                </button>
              )}
            </div>
          </div>

          <div className={tab === 'paste' ? 'block' : 'hidden'}>
            <div className="rounded-[8px] border border-[#E5E4DE] bg-[#F9F8F4]/60 p-4 min-h-[210px] flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="text" className="text-[13px] font-semibold text-[#122634]">
                  Agreement text
                </label>
                <span className="font-mono text-[11px] text-[#133C2D] font-medium">
                  {pastedText.length.toLocaleString()} / 50,000 chars
                </span>
              </div>
              <textarea
                id="text"
                rows={6}
                aria-label="Agreement text"
                value={pastedText}
                onChange={(e) => {
                  setPastedText(e.target.value);
                  setUploadError('');
                }}
                placeholder="Paste numbered rent agreement clauses here (separate clauses by blank lines or numbers)..."
                className="w-full rounded-[6px] border border-[#E5E4DE] bg-white p-3 text-[12.5px] leading-[1.6] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D] resize-y"
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    handleClearFile();
                    setPastedText(SAMPLE_PASTE_TEXT);
                  }}
                  className="bg-white hover:bg-[#F7F6F2] text-[#122634] text-[12.5px] font-medium px-3.5 py-1.5 rounded-[6px] border border-[#E5E4DE] shadow-sm transition-colors"
                >
                  Use sample text
                </button>
                <button
                  type="button"
                  onClick={() => setPastedText('')}
                  className="bg-white hover:bg-[#F7F6F2] text-[#4E585B] text-[12.5px] font-medium px-3.5 py-1.5 rounded-[6px] border border-[#E5E4DE] shadow-sm transition-colors"
                >
                  Clear text
                </button>
              </div>
            </div>
          </div>

          {uploadError && (
            <div
              role="alert"
              className="mt-4 rounded-[7px] bg-[#FDF2F1] border border-[#F2C9C5] px-3.5 py-2.5 text-[12.5px] font-medium text-[#9E2A2B]"
            >
              {uploadError}
            </div>
          )}

          <div className="mt-4 pt-2 flex flex-col items-start gap-3">
            <p className="text-[12px] text-[#6E7678]">
              {!currentUser
                ? 'Log in to check your own PDF or pasted text, or try the sample agreement without logging in.'
                : hasPdf
                ? `Ready to check ${selectedFile.name}.`
                : hasText
                ? 'Ready to check your pasted clauses.'
                : 'Upload a text PDF under 3 MB or paste clauses first.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                id="go"
                type="button"
                disabled={isAnalyzing}
                onClick={() => onCheck()}
                className="btn-primary-hover inline-flex items-center gap-2 bg-[#133C2D] text-white text-[13.5px] font-medium px-5 py-2.5 rounded-[6px] shadow-sm focus:outline-none disabled:opacity-65"
              >
                <span>
                  {isAnalyzing
                    ? 'Checking…'
                    : !currentUser && isReady
                    ? 'Log in to check agreement'
                    : isReady
                    ? 'Check agreement'
                    : 'Log in to check'}
                </span>
                <ArrowRight className="w-4 h-4 arrow-nudge" />
              </button>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={onTryDemo}
                className="btn-secondary-hover inline-flex items-center gap-2 bg-white text-[#133C2D] text-[13.5px] font-medium px-4 py-2.5 rounded-[6px] border border-[#CFE0D4] shadow-sm focus:outline-none disabled:opacity-65"
              >
                <span>Try sample agreement</span>
              </button>
            </div>
            {!currentUser && (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="text-[12px] font-medium text-[#133C2D] hover:underline focus:outline-none"
              >
                Already have an account? Log in
              </button>
            )}
          </div>
        </div>

        {/* Right Card: Before You Share */}
        <div className="lg:col-span-5 bg-white border border-[#E5E4DE] rounded-[10px] p-6 sm:p-7 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-2">
            BEFORE YOU SHARE
          </p>
          <h3 className="font-serif text-[26px] leading-[1.2] text-[#122634] mb-3">
            Keep the clauses.
            <br />
            Remove the details.
          </h3>
          <p className="text-[13.5px] leading-[1.6] text-[#4E585B] mb-5">
            In a real agreement, redact names, addresses, phone numbers, ID numbers and signatures. Keep the terms
            and timing needed to understand each clause.
          </p>

          <div className="rounded-[8px] bg-[#E5EEE8]/80 border border-[#CFE0D4] p-4">
            <div className="flex items-center gap-2 text-[#133C2D] font-semibold text-[13px] mb-1.5">
              <Lock className="w-4 h-4" />
              <span>Privacy notice</span>
            </div>
            <p className="text-[12.5px] leading-[1.55] text-[#4E585B]">
              When AI explanations are enabled, clause text is sent to an <strong>external LLM API</strong> to draft plain-English explanations. Remove personal details first. Summaries use <strong>unverified</strong> draft references and are <strong>not legal advice</strong>.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <button
          type="button"
          onClick={onBack}
          className="text-[13px] font-medium text-[#4E585B] hover:text-[#122634] transition-colors inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Intro
        </button>
      </div>
    </section>
  );
}

/**
 * Step 03: Checking Agreement Sequence
 */
function CheckingStep({
  docContext,
  isReducedMotion,
  isAnalyzing,
  analysisResult,
  analysisError,
  onBack,
  onComplete,
}) {
  const ctx = docContext || DOCUMENT_CONTEXTS.rent;
  const checklist = ctx.checklist;
  const totalItems = checklist.length;
  const [checkedCount, setCheckedCount] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    setCheckedCount(0);
    if (isReducedMotion) {
      if (analysisResult) setCheckedCount(totalItems);
      return;
    }

    timerRef.current = setInterval(() => {
      setCheckedCount((prev) => {
        if (prev >= totalItems - 1) return totalItems - 1;
        return prev + 1;
      });
    }, 450);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isReducedMotion, totalItems]);

  useEffect(() => {
    if (!analysisResult) return;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setCheckedCount(totalItems);
    const delay = isReducedMotion ? 0 : 420;
    const doneTimer = setTimeout(() => onComplete(), delay);
    return () => clearTimeout(doneTimer);
  }, [analysisResult, isReducedMotion, onComplete, totalItems]);

  useEffect(() => {
    if (!analysisError) return;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [analysisError]);

  const isDone = checkedCount >= totalItems && !!analysisResult;

  return (
    <section className="step-enter">
      <div className="mb-7">
        <p className="font-mono text-[11px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-2">
          03 / AGREEMENT CHECK
        </p>
        <h2 className="font-serif text-[38px] sm:text-[46px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal mb-2">
          {analysisError
            ? 'Check could not finish'
            : isDone
            ? 'Agreement check complete'
            : 'Checking your agreement'}
        </h2>
        <p className="text-[15px] text-[#4E585B]">
          Scanning clauses with DistilBERT, keyword safety checks, and critic-verified draft explanations.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Dark Evergreen Scanner Card */}
        <div className="lg:col-span-5 bg-[#133C2D] rounded-[12px] p-6 sm:p-7 flex flex-col justify-between min-h-[340px] relative overflow-hidden shadow-sm">
          <div className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#A4C1B2]">
            LIVE SCAN &nbsp;/&nbsp; DOC 01
          </div>

          <div className="relative mx-auto w-[160px] h-[200px] bg-white rounded-[4px] shadow-xl p-4 my-6 overflow-hidden">
            <div className="w-16 h-2.5 bg-[#133C2D]/20 rounded-sm mb-3" />
            <div className="space-y-2.5">
              <div className="h-1.5 bg-[#E6E4DD] rounded w-full" />
              <div className="h-1.5 bg-[#E6E4DD] rounded w-11/12" />
              <div className="h-2.5 bg-[#F2B6B4]/55 rounded w-full mt-3" />
              <div className="h-1.5 bg-[#E6E4DD] rounded w-10/12" />
              <div className="h-1.5 bg-[#E6E4DD] rounded w-full" />
              <div className="h-2.5 bg-[#F2B6B4]/55 rounded w-11/12 mt-3" />
              <div className="h-1.5 bg-[#E6E4DD] rounded w-4/5" />
            </div>

            {!analysisError && (
              <div className="scanner-bar absolute left-[-10%] right-[-10%] h-[3px] bg-[#6EE7B7] shadow-[0_0_12px_3px_rgba(110,231,183,0.75)] rounded-full" />
            )}
          </div>

          <div className="text-[12px] text-[#A4C1B2]">
            {analysisError
              ? 'Check stopped'
              : isDone
              ? 'Scan complete'
              : isReducedMotion
              ? 'Analyzing clauses…'
              : 'Analyzing clauses in real time…'}
          </div>
        </div>

        {/* Right Checklist Card */}
        <div className="lg:col-span-7 bg-white border border-[#E5E4DE] rounded-[12px] p-6 sm:p-7 flex flex-col justify-between shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium">
                  CLAUSE CHECKLIST
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#EDF3EF] border border-[#CFE0D4] font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#133C2D]">
                  {ctx.label}
                </span>
              </div>
              <span className="text-[12.5px] font-medium text-[#122634]">
                {checkedCount} of {totalItems} checked
              </span>
            </div>

            <div className="w-full h-[3px] bg-[#ECEAE4] rounded-full overflow-hidden mb-5">
              <div
                className="h-full bg-[#133C2D] transition-all duration-300"
                style={{ width: `${(checkedCount / totalItems) * 100}%` }}
              />
            </div>

            <ul className="divide-y divide-[#E5E4DE]/70">
              {checklist.map((item, idx) => {
                const isChecked = idx < checkedCount;
                const isChecking = idx === checkedCount && !analysisError;
                return (
                  <li
                    key={item.num}
                    className="flex items-center justify-between py-3 px-1 hover:bg-[#F9F8F4] rounded transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-[#6E7678]">{item.num}</span>
                      <span className="text-[13.5px] font-medium text-[#122634]">{item.name}</span>
                    </div>
                    <div>
                      {isChecked ? (
                        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1D5E3A]">
                          <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                          Checked
                        </span>
                      ) : isChecking ? (
                        <span className="text-[12px] font-medium text-[#133C2D]">Checking</span>
                      ) : (
                        <span className="text-[12px] text-[#6E7678]">Queued</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            {analysisError && (
              <div
                role="alert"
                className="mt-4 rounded-[8px] bg-[#FDF2F1] border border-[#F2C9C5] px-4 py-3 text-[13px] font-medium text-[#9E2A2B]"
              >
                {analysisError}
              </div>
            )}
          </div>

          <div className="pt-5 mt-2 flex items-center gap-3">
            {analysisResult && (
              <button
                type="button"
                onClick={onComplete}
                className="btn-primary-hover bg-[#133C2D] text-white text-[13px] font-medium px-4 py-2 rounded-[6px] shadow-sm focus:outline-none"
              >
                View results →
              </button>
            )}
            {isAnalyzing && !analysisResult && (
              <span className="text-[12.5px] text-[#6E7678]">Waiting for server response…</span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6">
        <button
          type="button"
          onClick={onBack}
          className="text-[13px] font-medium text-[#4E585B] hover:text-[#122634] transition-colors inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Upload
        </button>
      </div>
    </section>
  );
}

/**
 * Step 04: Agreement Review Results & Negotiation Toolkit
 */
function ResultsStep({ analysisResult, currentUser, onOpenAuth, onBackToUpload, onToast }) {
  const clauses = analysisResult?.clauses || [];
  const meta = analysisResult?.meta || {};

  const [filter, setFilter] = useState('all'); // 'all' | 'flagged' | 'high' | 'needs_review' | 'check' | 'none'
  const [page, setPage] = useState(1);
  const [expandedMap, setExpandedMap] = useState({});
  const [emailOpen, setEmailOpen] = useState(false);
  const [subject, setSubject] = useState(DEFAULT_EMAIL_SUBJECT);
  const [body, setBody] = useState(DEFAULT_EMAIL_BODY);
  const [copied, setCopied] = useState(false);

  const counts = { high: 0, needs_review: 0, check: 0, none: 0 };
  for (const c of clauses) {
    counts[c.risk] = (counts[c.risk] || 0) + 1;
  }

  const flaggedClauses = clauses.filter((c) => c.risk === 'high' || c.risk === 'needs_review');

  useEffect(() => {
    setFilter('all');
    setPage(1);
    const nextExpanded = {};
    clauses.forEach((_, idx) => {
      nextExpanded[idx] = true;
    });
    setExpandedMap(nextExpanded);
    const draft = buildEmailDraft(clauses);
    setSubject(draft.subject);
    setBody(draft.body);
    setEmailOpen(flaggedClauses.length > 0);
    setCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisResult]);

  const sortedIndexed = clauses
    .map((c, idx) => ({ ...c, _origIndex: idx + 1, _key: idx }))
    .sort((a, b) => {
      const ra = RISK_ORDER[a.risk] ?? 9;
      const rb = RISK_ORDER[b.risk] ?? 9;
      if (ra !== rb) return ra - rb;
      return a._origIndex - b._origIndex;
    });

  const filteredClauses = sortedIndexed.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'flagged') return c.risk === 'high' || c.risk === 'needs_review';
    return c.risk === filter;
  });

  const totalPages = Math.max(1, Math.ceil(filteredClauses.length / CLAUSES_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * CLAUSES_PER_PAGE;
  const pageClauses = filteredClauses.slice(pageStart, pageStart + CLAUSES_PER_PAGE);

  const toggleClause = (key) => {
    setExpandedMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFilter = (next) => {
    setPage(1);
    setFilter((prev) => (prev === next && next !== 'all' ? 'all' : next));
  };

  const handleDownloadPdf = () => {
    try {
      downloadPdfReport({
        clauses,
        counts,
        askPrompts: ASK_PROMPTS,
        topicsNotFound: meta.topics_not_found || [],
        extraRuleChecks: meta.extra_rule_checks || [],
        extraRuleDisclaimer: meta.extra_rule_disclaimer || '',
        isDemo: !!meta.demo,
      });
      onToast?.('PDF report downloaded');
    } catch {
      onToast?.('Could not generate PDF report');
    }
  };

  const getBadgeClasses = (risk) => {
    if (risk === 'high') return 'bg-[#F9E5E3] text-[#9E2A2B]';
    if (risk === 'needs_review') return 'bg-[#F8EED8] text-[#9A6300]';
    if (risk === 'check') return 'bg-[#E3EFE6] text-[#1D5E3A]';
    return 'bg-[#EFEFEA] text-[#475569]';
  };

  const getSourceDotClass = (source) => {
    if (source === 'llm') return 'bg-[#1D5E3A]';
    if (source === 'llm_failed') return 'bg-[#9E2A2B]';
    if (source === 'fixed_tip') return 'bg-[#B47A12]';
    return 'bg-[#94A3B8]';
  };

  const handleDraftEmail = () => {
    const draft = buildEmailDraft(clauses);
    setSubject(draft.subject);
    setBody(draft.body);
    setEmailOpen(true);
    setCopied(false);
  };

  const handleCopyEmail = async () => {
    const fullText = `${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      onToast?.('Email draft copied to clipboard');
    } catch {
      const temp = document.createElement('textarea');
      temp.value = fullText;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        onToast?.('Email draft copied to clipboard');
      } finally {
        document.body.removeChild(temp);
      }
    }
  };

  return (
    <section className="step-enter">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-2">
            04 / AGREEMENT REVIEW
          </p>
          <h2 className="font-serif text-[38px] sm:text-[46px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal mb-2">
            Your agreement review
          </h2>
          <p className="text-[15px] text-[#4E585B]">
            {clauses.length} clause{clauses.length === 1 ? '' : 's'} checked · DistilBERT + safety rules
            {meta.demo ? ' · Sample agreement demo (no login, no AI calls)' : ''}
          </p>
        </div>

        <button
          id="download-pdf"
          type="button"
          onClick={handleDownloadPdf}
          className="btn-secondary-hover self-start sm:self-auto inline-flex items-center gap-2 bg-white text-[#133C2D] text-[13px] font-semibold px-4 py-2.5 rounded-[7px] border border-[#CFE0D4] shadow-sm focus:outline-none whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          <span>Download PDF report</span>
        </button>
      </div>

      {/* Summary Risk Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <button
          type="button"
          onClick={() => toggleFilter('high')}
          className={`editorial-lift text-left rounded-[10px] bg-[#F7E1DF] px-5 py-4 border border-[#EDD0CC] focus:outline-none ${
            filter === 'high' ? 'ring-2 ring-[#133C2D]' : ''
          }`}
        >
          <div className="font-serif text-[32px] leading-none text-[#9E2A2B] font-medium mb-1">
            {pad2(counts.high)}
          </div>
          <div className="text-[13px] font-medium text-[#9E2A2B]">High risk</div>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('needs_review')}
          className={`editorial-lift text-left rounded-[10px] bg-[#F8EED8] px-5 py-4 border border-[#EADBB8] focus:outline-none ${
            filter === 'needs_review' ? 'ring-2 ring-[#133C2D]' : ''
          }`}
        >
          <div className="font-serif text-[32px] leading-none text-[#9A6300] font-medium mb-1">
            {pad2(counts.needs_review)}
          </div>
          <div className="text-[13px] font-medium text-[#9A6300]">Needs review</div>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('check')}
          className={`editorial-lift text-left rounded-[10px] bg-[#E3EFE6] px-5 py-4 border border-[#C8DFCE] focus:outline-none ${
            filter === 'check' ? 'ring-2 ring-[#133C2D]' : ''
          }`}
        >
          <div className="font-serif text-[32px] leading-none text-[#1D5E3A] font-medium mb-1">
            {pad2(counts.check)}
          </div>
          <div className="text-[13px] font-medium text-[#1D5E3A]">Looks standard</div>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('none')}
          className={`editorial-lift text-left rounded-[10px] bg-[#EFEFEA] px-5 py-4 border border-[#D7D5CC] focus:outline-none ${
            filter === 'none' ? 'ring-2 ring-[#133C2D]' : ''
          }`}
        >
          <div className="font-serif text-[32px] leading-none text-[#475569] font-medium mb-1">
            {pad2(counts.none)}
          </div>
          <div className="text-[13px] font-medium text-[#475569]">Other clause</div>
        </button>
      </div>

      {/* Amber Callout Banner */}
      <div className="rounded-[8px] bg-[#FCF4E3] border border-[#EADBB8] px-4 py-3.5 mb-5 text-[13px] text-[#9A6300] leading-[1.5]">
        <strong className="font-semibold text-[#7A4F00]">Unverified references</strong> — Clause
        guidance refers to unverified draft references. Information only, not legal advice. Verify
        references, wording, and applicable state tenancy law before relying on any finding.
      </div>

      {/* Phase 1: Important Topics Coverage Check */}
      {Array.isArray(meta.topic_coverage) && meta.topic_coverage.length > 0 && (() => {
        const notFound = meta.topics_not_found || meta.topic_coverage.filter((t) => !t.found);
        if (notFound.length === 0) {
          return (
            <div
              id="topics-coverage"
              className="rounded-[10px] bg-[#E3EFE6]/70 border border-[#C8DFCE] px-4 py-3 mb-7 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#1D5E3A]"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                All {meta.topic_coverage.length} key topics were found in the text we read.
              </span>
              <span className="text-[12px] text-[#35594B]">
                {meta.topic_coverage.map((t) => t.label).join(' · ')}
              </span>
            </div>
          );
        }
        return (
          <div
            id="topics-coverage"
            className="rounded-[10px] bg-white border border-[#E5E4DE] px-5 py-4 mb-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
          >
            <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-1">
              TOPIC COVERAGE
            </p>
            <h3 className="text-[16px] font-semibold text-[#122634] mb-1">
              Not found in the text we read
            </h3>
            <p className="text-[13px] text-[#4E585B] leading-[1.55] mb-3">
              These important topics were not found in the text we read. They may be omitted, worded
              differently, or outside the text submitted.
            </p>
            <div className="flex flex-wrap gap-2">
              {notFound.map((topic) => (
                <span
                  key={topic.id}
                  title={topic.note}
                  className="inline-flex items-center px-3 py-1 rounded-full bg-[#F3F2ED] border border-[#D8DDD6] text-[12px] font-medium text-[#122634]"
                >
                  {topic.label}
                </span>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Phase 3: Basic heuristic rule checks (explicitly marked NOT model-tested) */}
      {Array.isArray(meta.extra_rule_checks) && (
        <section
          id="extra-rule-checks"
          aria-labelledby="extra-rule-checks-heading"
          className="rounded-[10px] bg-white border border-[#E5E4DE] px-5 py-4 mb-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
            <div>
              <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-1">
                ADDITIONAL RULE CHECKS
              </p>
              <h3
                id="extra-rule-checks-heading"
                className="text-[16px] font-semibold text-[#122634]"
              >
                Late fees, owner entry &amp; guest restrictions
              </h3>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-[5px] bg-[#EFEFEA] border border-[#D7D5CC] text-[11px] font-semibold text-[#475569] whitespace-nowrap">
              Not model-tested
            </span>
          </div>

          <p className="text-[12.5px] text-[#4E585B] leading-[1.55] mb-3">
            {meta.extra_rule_disclaimer ||
              'Basic keyword checks for late fees, owner entry, and guest restrictions. These checks are not model-tested and may miss clauses or flag benign wording.'}
          </p>

          {meta.extra_rule_checks.length === 0 ? (
            <p className="text-[13px] text-[#6E7678]">
              No late fee, owner entry, or guest restriction patterns matched the text we read.
            </p>
          ) : (
            <div className="space-y-3">
              {meta.extra_rule_checks.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[8px] border border-[#E5E4DE] bg-[#F9F8F4]/70 px-4 py-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-[#122634]">
                        {item.label}
                      </span>
                      <span className="font-mono text-[11px] text-[#6E7678]">
                        Clause {pad2(item.clause_number)}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-[5px] text-[11px] font-medium ${
                        item.severity === 'caution'
                          ? 'bg-[#F8EED8] text-[#9A6300]'
                          : 'bg-[#EFEFEA] text-[#475569]'
                      }`}
                    >
                      Basic rule check — not model-tested
                    </span>
                  </div>
                  <p className="text-[13px] font-medium text-[#122634] leading-snug">
                    “{item.excerpt}”
                  </p>
                  <p className="text-[12.5px] text-[#4E585B] leading-[1.5]">{item.note}</p>
                  <p className="text-[12px] text-[#133C2D] leading-[1.5]">
                    <strong className="font-semibold">What to ask for:</strong> {item.ask_for}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Main 2-column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <div className="lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div id="clauses-top" className="scroll-mt-6">
              <h3 className="font-serif text-[28px] leading-tight text-[#122634]">
                Clauses to review
              </h3>
              <p className="text-[13.5px] text-[#4E585B] mt-0.5">
                High-risk clauses appear first.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setFilter('all');
                }}
                className={`px-3 py-1 rounded-full text-[12px] font-medium border transition-all duration-200 ${
                  filter === 'all'
                    ? 'bg-[#133C2D] text-white border-[#133C2D]'
                    : 'bg-white text-[#4E585B] border-[#E5E4DE] hover:border-[#133C2D]/40'
                }`}
              >
                Show all
              </button>
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setFilter('flagged');
                }}
                className={`px-3 py-1 rounded-full text-[12px] font-medium border transition-all duration-200 ${
                  filter === 'flagged'
                    ? 'bg-[#133C2D] text-white border-[#133C2D]'
                    : 'bg-white text-[#4E585B] border-[#E5E4DE] hover:border-[#133C2D]/40'
                }`}
              >
                Flagged only
              </button>
            </div>
          </div>

          <div id="out" aria-live="polite" className="space-y-3.5">
            {pageClauses.length === 0 ? (
              <div className="bg-white border border-[#E5E4DE] rounded-[10px] p-6 text-center text-[13.5px] text-[#6E7678]">
                No clauses match this filter.
              </div>
            ) : (
              pageClauses.map((clause) => {
                const isOpen = !!expandedMap[clause._key];
                const risk = RISK_LABELS[clause.risk] ? clause.risk : 'none';
                const srcKey = SOURCE_NOTES[clause.source] ? clause.source : 'classifier';
                let srcNote = SOURCE_NOTES[srcKey];
                if (srcKey === 'llm_failed' && clause.llm_error) {
                  srcNote += ` (${clause.llm_error})`;
                }
                const askText = ASK_PROMPTS[clause.type] || ASK_PROMPTS.Other;
                return (
                  <article
                    key={clause._key}
                    className={`accordion-item bg-white border border-[#E5E4DE] rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-[#CFDAD2] transition-colors ${
                      isOpen ? 'open' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleClause(clause._key)}
                      aria-expanded={isOpen}
                      className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left focus:outline-none"
                    >
                      <div>
                        <h4 className="text-[15px] font-semibold text-[#122634] leading-snug">
                          {clause.type}
                        </h4>
                        <p className="text-[12px] text-[#6E7678] mt-0.5">
                          Clause {pad2(clause._origIndex)}
                          {typeof clause.confidence === 'number'
                            ? ` · ${Math.round(clause.confidence * 100)}% confidence`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium whitespace-nowrap ${getBadgeClasses(
                            risk
                          )}`}
                        >
                          {RISK_LABELS[risk]}
                        </span>
                        <span className="text-[#133C2D] w-4 flex justify-center">
                          {isOpen ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                        </span>
                      </div>
                    </button>

                    <div className="accordion-content">
                      <div className="accordion-inner">
                        <div className="px-5 pb-5 pt-3 border-t border-[#E5E4DE]/70 space-y-2.5">
                          <p className="text-[14.5px] font-semibold text-[#122634] leading-snug">
                            <mark className="bg-transparent text-inherit">“{clause.text}”</mark>
                          </p>
                          <p className="text-[13.5px] text-[#4E585B] leading-[1.55]">
                            {clause.tip}
                          </p>
                          <div className="pt-1">
                            <p className="text-[12.5px] font-semibold text-[#133C2D] mb-0.5">
                              What to ask for
                            </p>
                            <p className="text-[13.5px] text-[#4E585B] leading-[1.55]">
                              {askText}
                            </p>
                          </div>
                          <div className="pt-2 border-t border-dashed border-[#E5E4DE] flex items-center gap-2 text-[11.5px] text-[#6E7678]">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${getSourceDotClass(
                                srcKey
                              )}`}
                            />
                            <span>{srcNote} · Not legal advice.</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {totalPages > 1 && (
            <div
              id="pagination"
              className="mt-5 flex items-center justify-between gap-3 rounded-[10px] bg-white border border-[#E5E4DE] px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  const el = document.getElementById('clauses-top');
                  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.querySelector('.reduced-motion');
                  el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
                }}
                className="btn-secondary-hover inline-flex items-center gap-1.5 bg-white text-[#122634] text-[12.5px] font-medium px-3.5 py-1.5 rounded-[6px] border border-[#D8DDD6] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>

              <span className="font-mono text-[12px] font-medium text-[#122634]">
                Page {safePage} of {totalPages}
              </span>

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => {
                  setPage((p) => Math.min(totalPages, p + 1));
                  const el = document.getElementById('clauses-top');
                  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.querySelector('.reduced-motion');
                  el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
                }}
                className="btn-secondary-hover inline-flex items-center gap-1.5 bg-white text-[#122634] text-[12.5px] font-medium px-3.5 py-1.5 rounded-[6px] border border-[#D8DDD6] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="mt-6">
            <button
              type="button"
              onClick={onBackToUpload}
              className="text-[13px] font-medium text-[#4E585B] hover:text-[#122634] transition-colors inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Check another agreement
            </button>
          </div>
        </div>

        {/* Right Sticky Negotiation Toolkit */}
        <aside className="lg:col-span-4 lg:sticky lg:top-6 bg-white border border-[#E5E4DE] rounded-[10px] p-5 sm:p-6 shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-1.5">
            NEGOTIATION TOOLKIT
          </p>
          <h3 className="font-serif text-[26px] leading-tight text-[#122634] mb-2">
            Draft an email
          </h3>
          <p className="text-[12.5px] leading-[1.55] text-[#4E585B] mb-4">
            Edit the draft before sending it. Adjust placeholders for your rent agreement.
          </p>

          <button
            id="draft-email"
            type="button"
            onClick={handleDraftEmail}
            className="btn-secondary-hover w-full bg-white text-[#122634] text-[13px] font-medium py-2.5 px-4 rounded-[6px] border border-[#E5E4DE] shadow-sm focus:outline-none mb-3"
          >
            Draft negotiation email
          </button>

          <div id="email-box" className={emailOpen ? 'block' : 'hidden'}>
            <div className="mb-3">
              <label htmlFor="email-subject" className="sr-only">
                Email Subject
              </label>
              <input
                id="email-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-[6px] border border-[#E5E4DE] bg-[#F9F8F4]/60 px-3 py-2 text-[12.5px] font-medium text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
              />
            </div>

            <div className="mb-4">
              <label htmlFor="email-text" className="sr-only">
                Email Body
              </label>
              <textarea
                id="email-text"
                rows={9}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full rounded-[6px] border border-[#E5E4DE] bg-[#F9F8F4]/60 p-3 text-[12.5px] leading-[1.6] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D] resize-y"
              />
            </div>

            <div className="flex flex-col gap-2.5">
              <a
                id="open-email-app"
                href={`mailto:?subject=${encodeURIComponent(subject.replace(/^Subject:\s*/i, ''))}&body=${encodeURIComponent(body)}`}
                className="btn-primary-hover w-full inline-flex items-center justify-center gap-2 bg-[#133C2D] text-white text-[13px] font-medium py-2.5 px-4 rounded-[6px] shadow-sm focus:outline-none"
              >
                <Mail className="w-4 h-4" />
                <span>Open in email app</span>
              </a>

              <button
                id="copy-email"
                type="button"
                onClick={handleCopyEmail}
                className="btn-secondary-hover w-full bg-white text-[#122634] text-[13px] font-medium py-2.5 px-4 rounded-[6px] border border-[#E5E4DE] shadow-sm focus:outline-none"
              >
                {copied ? 'Copied!' : 'Copy email'}
              </button>
            </div>

            <p className="mt-2 text-center text-[11px] text-[#6E7678] leading-snug">
              Nothing is sent automatically. For very long drafts, use Copy email.
            </p>

            <p
              id="copy-status"
              aria-live="polite"
              className="mt-1.5 text-center text-[12px] font-medium text-[#1D5E3A] min-h-[18px]"
            >
              {copied ? 'Copied!' : ''}
            </p>
          </div>
        </aside>
      </div>

      {/* Phase 2: Ask your agreement (LangGraph Q&A agent, logged-in users only) */}
      <AskAgreementCard
        clauses={clauses}
        currentUser={currentUser}
        onOpenAuth={onOpenAuth}
      />
    </section>
  );
}

/**
 * Full Editorial Website Footer
 */
function Footer({ onHome, onGoStep, onScrollSection, onOpenContact }) {
  return (
    <footer className="w-full border-t border-[#E5E4DE] bg-[#F9F8F4] mt-16">
      <div className="max-w-[1180px] mx-auto px-5 sm:px-8 pt-12 pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pb-10 border-b border-[#E5E4DE]">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-4">
            <BrandLogo onClick={onHome} />
            <p className="text-[13.5px] leading-[1.6] text-[#4E585B] max-w-[300px]">
              Open every clause before you sign. Make informed decisions with AI-powered clause analysis.
            </p>

            <div className="pt-2 space-y-1.5">
              <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium">
                Stay connected
              </p>
              <div className="flex flex-col items-start gap-1 text-[13px]">
                <button
                  type="button"
                  onClick={() => onOpenContact('OpenClause Support')}
                  className="text-[#122634] hover:text-[#133C2D] transition-colors inline-flex items-center gap-2 group focus:outline-none"
                >
                  <span className="group-hover:translate-x-0.5 transition-transform">
                    Contact support
                  </span>
                </button>
                <a
                  href="tel:+919696243927"
                  className="text-[#122634] hover:text-[#133C2D] transition-colors inline-flex items-center gap-2 group font-mono text-[12.5px]"
                >
                  <span className="group-hover:translate-x-0.5 transition-transform">
                    +91 9696243927
                  </span>
                </a>
              </div>
            </div>
          </div>

          {/* 4 Link Columns */}
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-8">
            <div>
              <h4 className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-3.5">
                Product
              </h4>
              <ul className="space-y-2.5 text-[13px] text-[#4E585B]">
                <li>
                  <button
                    type="button"
                    onClick={() => onScrollSection('how-it-works')}
                    className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block"
                  >
                    How it works
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onScrollSection('features')}
                    className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block"
                  >
                    Features
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onScrollSection('pricing')}
                    className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block"
                  >
                    Pricing
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onGoStep(2)}
                    className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block"
                  >
                    Check agreement
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onHome}
                    className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block"
                  >
                    FAQ
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-3.5">
                Company
              </h4>
              <ul className="space-y-2.5 text-[13px] text-[#4E585B]">
                <li>
                  <a href="#about" onClick={(e) => e.preventDefault()} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block">
                    About us
                  </a>
                </li>
                <li>
                  <button type="button" onClick={() => onOpenContact('OpenClause Contact')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Contact us
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onOpenContact('OpenClause Feedback')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Feedback
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onOpenContact('OpenClause Support')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Support
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-3.5">
                Legal
              </h4>
              <ul className="space-y-2.5 text-[13px] text-[#4E585B]">
                <li>
                  <a href="#privacy" onClick={(e) => e.preventDefault()} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block">
                    Privacy policy
                  </a>
                </li>
                <li>
                  <a href="#terms" onClick={(e) => e.preventDefault()} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block">
                    Terms of service
                  </a>
                </li>
                <li>
                  <a href="#disclaimer" onClick={(e) => e.preventDefault()} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block">
                    Disclaimer
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-3.5">
                Contact
              </h4>
              <ul className="space-y-2.5 text-[13px] text-[#4E585B]">
                <li>
                  <button type="button" onClick={() => onOpenContact('OpenClause Email Support')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Email support
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onOpenContact('OpenClause Help Centre')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Help centre
                  </button>
                </li>
                <li>
                  <button type="button" onClick={() => onOpenContact('Report an issue — OpenClause')} className="hover:text-[#133C2D] transition-colors hover:translate-x-0.5 transform inline-block focus:outline-none">
                    Report an issue
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[12px]">
          <span className="font-medium text-[#122634]">
            © 2026 OpenClause. All rights reserved.
          </span>
          <span className="text-[#6E7678] sm:text-right max-w-[540px] leading-relaxed">
            Information only, not legal advice. AI-generated analysis may contain errors. Always
            verify legal references independently.
          </span>
        </div>
      </div>
    </footer>
  );
}

// ============================================================================
// MAIN APP COMPONENT
// ============================================================================

export default function App() {
  const [currentStep, setCurrentStep] = useState(1);
  const [maxStep, setMaxStep] = useState(2);
  const [isReducedMotion, setIsReducedMotion] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [currentUser, setCurrentUser] = useState(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [inputTab, setInputTab] = useState('pdf');
  const [selectedFile, setSelectedFile] = useState(null);
  const [pastedText, setPastedText] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [analysisError, setAnalysisError] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState('login');
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactSubject, setContactSubject] = useState('OpenClause Support');
  const [docContext, setDocContext] = useState(DOCUMENT_CONTEXTS.rent);

  const [toastText, setToastText] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((text) => {
    setToastText(text);
    setToastVisible(true);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastVisible(false), 2800);
  }, []);

  const goToStep = useCallback(
    (step) => {
      setCurrentStep(step);
      setMaxStep((prev) => Math.max(prev, step));
      // Always land cleanly at the top when switching steps (prevents clipped headers).
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  const handleTryDemo = useCallback(async () => {
    if (isAnalyzing) return;
    setUploadError('');
    setAnalysisError('');
    setAnalysisResult(null);
    setDocContext(DOCUMENT_CONTEXTS.rent);
    setIsAnalyzing(true);
    goToStep(3);

    try {
      const res = await fetch('/demo', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setAnalysisError(data.error || 'Could not load the sample agreement.');
        return;
      }
      setAnalysisResult(data);
      setMaxStep(4);
    } catch {
      setAnalysisError('Could not load the sample agreement. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  }, [isAnalyzing, goToStep]);

  const handleRunCheck = useCallback(async () => {
    if (isAnalyzing) return;
    setUploadError('');
    setAnalysisError('');
    setAnalysisResult(null);

    if (selectedFile && selectedFile.size > MAX_PDF_BYTES) {
      setUploadError('Choose a PDF under 3 MB.');
      return;
    }

    if (!selectedFile && !pastedText.trim()) {
      setUploadError('Upload a text PDF under 3 MB or paste at least one clause, or click Try sample agreement.');
      return;
    }

    if (!currentUser) {
      setUploadError('Please log in to analyze your own agreement, or click Try sample agreement.');
      setAuthInitialTab('login');
      setAuthModalOpen(true);
      return;
    }

    setDocContext(
      detectDocumentContext({
        fileName: selectedFile?.name || '',
        text: pastedText,
        isDemo: false,
      })
    );
    setIsAnalyzing(true);
    goToStep(3);

    try {
      const payload = selectedFile
        ? { pdf: await fileToBase64(selectedFile) }
        : { text: pastedText };
      const res = await fetch('/', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data.requiresAuth) {
        setIsAnalyzing(false);
        goToStep(2);
        setUploadError(data.error || 'Please log in to analyze your own agreement.');
        setAuthInitialTab('login');
        setAuthModalOpen(true);
        return;
      }
      if (!res.ok || data.error) {
        setAnalysisError(data.error || 'The check failed. Please try again.');
        return;
      }
      const combinedText = (data.clauses || []).map((c) => c.text || '').join(' ');
      setDocContext(
        detectDocumentContext({
          fileName: selectedFile?.name || '',
          text: `${pastedText} ${combinedText}`,
          isDemo: !!data.meta?.demo,
        })
      );
      setAnalysisResult(data);
      setMaxStep(4);
    } catch {
      setAnalysisError('The check failed. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  }, [isAnalyzing, selectedFile, pastedText, currentUser, goToStep]);

  const scrollToHomeSection = (sectionId) => {
    if (currentStep !== 1) {
      setCurrentStep(1);
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({
          behavior: isReducedMotion ? 'auto' : 'smooth',
        });
      }, 120);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({
        behavior: isReducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const handleOpenAuth = (tab) => {
    setAuthInitialTab(tab);
    setAuthModalOpen(true);
  };

  const handleSelectPlan = (plan) => {
    if (plan.id === 'free') {
      goToStep(2);
      return;
    }
    showToast(`One-time pack selected: ${plan.name} — Demo checkout`);
  };

  const handleAuthenticate = (fullName, email, mode) => {
    setCurrentUser({ fullName, email });
    setAuthModalOpen(false);
    const firstName = (fullName || email).trim().split(/\s+/)[0];
    showToast(
      mode === 'login'
        ? `Welcome back, ${firstName}`
        : `Account verified · Signed in as ${firstName}`
    );
  };

  const handleSignOut = async () => {
    try {
      await fetch('/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
    } catch {
      // Clear local UI state even if network hiccups
    }
    setCurrentUser(null);
    setDropdownOpen(false);
    showToast('Signed out');
  };

  // Restore real authenticated session from HttpOnly cookie on initial load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/auth/me', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        if (active && data?.authenticated && data.user) {
          setCurrentUser({
            fullName: data.user.name || data.user.email,
            email: data.user.email,
            emailVerified: !!data.user.emailVerified,
          });
        }
      } catch {
        // Unauthenticated or Cognito not configured locally
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Global cursor-reactive fluid drift & liquid sheen on cards and magnetic buttons
  useEffect(() => {
    if (isReducedMotion) return;

    const handleGlobalMove = (e) => {
      // Update liquid sheen & buoyant tilt on interactive editorial cards
      const cards = document.querySelectorAll('.editorial-lift');
      cards.forEach((card) => {
        const rect = card.getBoundingClientRect();
        const isNear =
          e.clientX >= rect.left - 80 &&
          e.clientX <= rect.right + 80 &&
          e.clientY >= rect.top - 80 &&
          e.clientY <= rect.bottom + 80;

        if (!isNear) return;
        const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);

        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (inside) {
          const rx = (0.5 - py) * 3.5;
          const ry = (px - 0.5) * 3.5;
          card.style.setProperty('--card-rx', `${rx.toFixed(2)}deg`);
          card.style.setProperty('--card-ry', `${ry.toFixed(2)}deg`);
        } else {
          card.style.setProperty('--card-rx', '0deg');
          card.style.setProperty('--card-ry', '0deg');
        }
      });

      // Gentle magnetic nudge on primary/secondary buttons
      const buttons = document.querySelectorAll('.btn-primary-hover, .btn-secondary-hover');
      buttons.forEach((btn) => {
        const rect = btn.getBoundingClientRect();
        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (inside) {
          const px = (e.clientX - rect.left) / rect.width;
          const py = (e.clientY - rect.top) / rect.height;
          btn.style.setProperty('--bx', `${(px * 100).toFixed(1)}%`);
          btn.style.setProperty('--by', `${(py * 100).toFixed(1)}%`);
          const dx = (px - 0.5) * 5;
          const dy = (py - 0.5) * 4;
          btn.style.setProperty('--mag-x', `${dx.toFixed(1)}px`);
          btn.style.setProperty('--mag-y', `${dy.toFixed(1)}px`);
        } else {
          btn.style.setProperty('--mag-x', '0px');
          btn.style.setProperty('--mag-y', '0px');
        }
      });
    };

    window.addEventListener('pointermove', handleGlobalMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleGlobalMove);
  }, [isReducedMotion, currentStep]);

  return (
    <div className={`relative min-h-screen flex flex-col bg-[#F9F8F4] text-[#122634] font-sans overflow-x-clip ${isReducedMotion ? 'reduced-motion' : ''}`}>
      {/* Ambient fluid water canvas behind page content */}
      <WaterFlowCanvas isReducedMotion={isReducedMotion} />

      {/* Google Fonts & Custom Design System Styles */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400;1,6..72,500&display=swap');

        .font-serif { font-family: 'Newsreader', Georgia, serif; }
        .font-sans { font-family: 'Inter', system-ui, sans-serif; }
        .font-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }

        .sage-paper-bg {
          background:
            radial-gradient(circle at 18% 15%, rgba(255, 255, 255, 0.58) 0%, rgba(255, 255, 255, 0.14) 55%, rgba(212, 228, 217, 0.35) 100%),
            radial-gradient(rgba(19, 60, 45, 0.045) 1px, transparent 0),
            rgba(224, 235, 227, 0.72);
          background-size: 100% 100%, 16px 16px, 100% 100%;
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.72),
            inset 0 -1px 0 rgba(19, 60, 45, 0.05),
            0 18px 40px -24px rgba(19, 60, 45, 0.22),
            0 2px 10px rgba(19, 60, 45, 0.04);
        }

        .specimen-stage { perspective: 1100px; transform-style: preserve-3d; }
        .specimen-3d-rig {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          transform-style: preserve-3d;
          transform: rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg));
          transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform;
        }
        .specimen-3d-rig.is-resetting {
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .reduced-motion .specimen-3d-rig {
          transform: none !important;
          transition: none !important;
        }

        .specimen-vellum-card {
          position: absolute;
          width: 248px;
          height: 312px;
          border-radius: 6px;
          background: linear-gradient(145deg, rgba(255, 255, 255, 0.52), rgba(232, 240, 234, 0.34));
          border: 1px solid rgba(255, 255, 255, 0.68);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          box-shadow: 0 18px 34px -18px rgba(18, 38, 52, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.78);
          transform: translate3d(-10px, 16px, -42px) rotate(-11deg);
          transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.5s ease;
        }
        @media (min-width: 640px) {
          .specimen-vellum-card { width: 282px; height: 354px; }
        }
        .specimen-vellum-card.unfolded {
          transform: translate3d(-34px, 14px, -68px) rotate(-14deg);
          opacity: 0.78;
        }

        .specimen-wrapper {
          overflow: hidden;
          transform-style: preserve-3d;
          transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.7s cubic-bezier(0.22, 1, 0.36, 1);
          transform: translate3d(0px, 0px, 28px) rotate(-7.5deg) scale(1);
          background: linear-gradient(155deg, rgba(253, 252, 249, 0.96), rgba(248, 246, 239, 0.9));
          box-shadow: 0 26px 46px -18px rgba(18, 38, 52, 0.28), 0 8px 18px -6px rgba(18, 38, 52, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.9);
        }
        .specimen-wrapper.unfolded {
          transform: translate3d(12px, -6px, 64px) rotate(0deg) scale(1.06);
          box-shadow: 0 34px 58px -18px rgba(18, 38, 52, 0.32), 0 12px 24px -8px rgba(18, 38, 52, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.95);
        }
        .reduced-motion .specimen-wrapper,
        .reduced-motion .specimen-vellum-card,
        .reduced-motion .specimen-back-sheet {
          transition: none !important;
        }
        .reduced-motion .specimen-wrapper { transform: rotate(-7.5deg) scale(1) !important; }
        .reduced-motion .specimen-wrapper.unfolded { transform: rotate(0deg) scale(1.04) !important; }

        .specimen-sheen {
          position: absolute;
          inset: 0;
          pointer-events: none;
          border-radius: 2px;
          background: radial-gradient(260px circle at var(--glare-x, 30%) var(--glare-y, 20%), rgba(255, 255, 255, 0.48) 0%, rgba(255, 255, 255, 0.14) 32%, rgba(255, 255, 255, 0) 68%);
          opacity: var(--glare-opacity, 0.35);
          transition: opacity 0.35s ease;
          mix-blend-mode: soft-light;
        }
        .reduced-motion .specimen-sheen { opacity: 0 !important; }

        .specimen-back-sheet {
          transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.5s ease;
          transform: translate3d(8px, 12px, -14px) rotate(3.5deg);
          background: linear-gradient(155deg, rgba(243, 240, 232, 0.88), rgba(235, 231, 221, 0.78));
          backdrop-filter: blur(4px);
          -webkit-backdrop-filter: blur(4px);
        }
        .specimen-back-sheet.unfolded {
          transform: translate3d(28px, 12px, -24px) rotate(9deg);
          opacity: 0.72;
        }

        @keyframes fadeSlideIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .step-enter { animation: fadeSlideIn 0.35s ease-out forwards; }
        .reduced-motion .step-enter { animation: none !important; opacity: 1 !important; transform: none !important; }

        @keyframes scanSweep {
          0% { top: 10%; opacity: 0.85; }
          50% { top: 82%; opacity: 1; }
          100% { top: 10%; opacity: 0.85; }
        }
        .scanner-bar { animation: scanSweep 2.4s ease-in-out infinite; }
        .reduced-motion .scanner-bar { animation: none !important; top: 46%; }

        .accordion-content {
          display: grid;
          grid-template-rows: 0fr;
          transition: grid-template-rows 0.28s ease-out;
        }
        .accordion-item.open .accordion-content { grid-template-rows: 1fr; }
        .accordion-inner { overflow: hidden; }
        .reduced-motion .accordion-content { transition: none !important; }

        html {
          scroll-behavior: smooth;
          scroll-padding-top: 24px;
        }
        body:has(.reduced-motion),
        .reduced-motion {
          scroll-behavior: auto;
        }
        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
        }

        .bento-center-gradient {
          background: linear-gradient(160deg, #0f3326 0%, #154534 55%, #1d5943 100%);
        }

        .editorial-lift {
          position: relative;
          overflow: hidden;
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s ease, border-color 0.22s ease;
        }
        .editorial-lift:hover {
          transform: translateY(-4px);
          border-color: #b7c8bc;
          box-shadow: 0 0 0 1px rgba(19, 60, 45, 0.14), 0 10px 26px rgba(19, 60, 45, 0.14);
        }
        .reduced-motion .editorial-lift,
        .reduced-motion .editorial-lift:hover {
          transform: none !important;
          transition: none !important;
        }
        .accordion-item {
          transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, border-color 0.2s ease;
        }
        .accordion-item:hover {
          transform: translateY(-2px);
          border-color: #b7c8bc;
          box-shadow: 0 0 0 1px rgba(19, 60, 45, 0.1), 0 8px 20px rgba(19, 60, 45, 0.1);
        }
        .reduced-motion .accordion-item,
        .reduced-motion .accordion-item:hover {
          transform: none !important;
          transition: none !important;
        }

        .btn-primary-hover {
          position: relative;
          overflow: hidden;
          transform: translate3d(var(--mag-x, 0px), var(--mag-y, 0px), 0);
          transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, box-shadow 0.2s ease;
        }
        .btn-primary-hover::before {
          content: '';
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: radial-gradient(
            120px circle at var(--bx, 50%) var(--by, 50%),
            rgba(255, 255, 255, 0.22) 0%,
            transparent 70%
          );
          opacity: 0;
          transition: opacity 0.28s ease;
        }
        .btn-primary-hover:hover {
          background-color: #0D2B20;
          transform: translate3d(var(--mag-x, 0px), calc(var(--mag-y, 0px) - 1px), 0);
          box-shadow: 0 8px 18px -6px rgba(19, 60, 45, 0.38);
        }
        .btn-primary-hover:hover::before { opacity: 1; }
        .btn-primary-hover:hover .arrow-nudge { transform: translateX(3px); }
        .arrow-nudge { transition: transform 0.18s ease; }

        .btn-secondary-hover {
          position: relative;
          overflow: hidden;
          transform: translate3d(var(--mag-x, 0px), var(--mag-y, 0px), 0);
          transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease, border-color 0.2s ease;
        }
        .btn-secondary-hover::before {
          content: '';
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: radial-gradient(
            120px circle at var(--bx, 50%) var(--by, 50%),
            rgba(19, 60, 45, 0.08) 0%,
            transparent 72%
          );
          opacity: 0;
          transition: opacity 0.28s ease;
        }
        .btn-secondary-hover:hover {
          background-color: #F3F2ED;
          border-color: #CFDAD2;
          transform: translate3d(var(--mag-x, 0px), calc(var(--mag-y, 0px) - 1px), 0);
        }
        .btn-secondary-hover:hover::before { opacity: 1; }
        .reduced-motion .btn-primary-hover,
        .reduced-motion .btn-secondary-hover {
          transform: none !important;
          transition: none !important;
        }
        .reduced-motion .btn-primary-hover::before,
        .reduced-motion .btn-secondary-hover::before {
          display: none !important;
        }
      `}</style>

      <div className="relative z-10 flex flex-col flex-1">
      <Header
        currentUser={currentUser}
        onHome={() => goToStep(1)}
        onOpenAuth={handleOpenAuth}
        onSignOut={handleSignOut}
        dropdownOpen={dropdownOpen}
        setDropdownOpen={setDropdownOpen}
      />

      <Stepper
        currentStep={currentStep}
        maxStep={maxStep}
        onSelectStep={goToStep}
        isReducedMotion={isReducedMotion}
      />

      <main className="flex-1 w-full max-w-[1180px] mx-auto px-5 sm:px-8 py-8 sm:py-10 flex flex-col justify-start">
        {currentStep === 1 && (
          <IntroStep
            onNext={() => goToStep(2)}
            onTryDemo={handleTryDemo}
            isAnalyzing={isAnalyzing}
            isReducedMotion={isReducedMotion}
            onToggleReducedMotion={() => setIsReducedMotion((prev) => !prev)}
            onSelectPlan={handleSelectPlan}
          />
        )}
        {currentStep === 2 && (
          <UploadStep
            tab={inputTab}
            setTab={setInputTab}
            selectedFile={selectedFile}
            onSelectFile={setSelectedFile}
            pastedText={pastedText}
            setPastedText={setPastedText}
            uploadError={uploadError}
            setUploadError={setUploadError}
            isAnalyzing={isAnalyzing}
            currentUser={currentUser}
            onOpenAuth={handleOpenAuth}
            onBack={() => goToStep(1)}
            onCheck={handleRunCheck}
            onTryDemo={handleTryDemo}
          />
        )}
        {currentStep === 3 && (
          <CheckingStep
            docContext={docContext}
            isReducedMotion={isReducedMotion}
            isAnalyzing={isAnalyzing}
            analysisResult={analysisResult}
            analysisError={analysisError}
            onBack={() => goToStep(2)}
            onComplete={() => goToStep(4)}
          />
        )}
        {currentStep === 4 && (
          <ResultsStep
            analysisResult={analysisResult}
            currentUser={currentUser}
            onOpenAuth={handleOpenAuth}
            onBackToUpload={() => goToStep(2)}
            onToast={showToast}
          />
        )}
      </main>

      <Footer
        onHome={() => goToStep(1)}
        onGoStep={goToStep}
        onScrollSection={scrollToHomeSection}
        onOpenContact={(subj) => {
          setContactSubject(subj || 'OpenClause Support');
          setContactModalOpen(true);
        }}
      />
      </div>

      <AuthModal
        isOpen={authModalOpen}
        initialTab={authInitialTab}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticate={handleAuthenticate}
      />

      <ContactModal
        isOpen={contactModalOpen}
        initialSubject={contactSubject}
        currentUser={currentUser}
        onClose={() => setContactModalOpen(false)}
        onOpenAuth={handleOpenAuth}
        onToast={showToast}
      />

      {/* Editorial Toast Notification */}
      <div
        className={`fixed bottom-5 right-5 z-[60] pointer-events-none transition-all duration-300 bg-[#0F2A20] text-white text-[13px] font-medium px-4 py-2.5 rounded-[8px] shadow-[0_12px_28px_-6px_rgba(15,42,32,0.35)] border border-[#1E4636] flex items-center gap-2 ${
          toastVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
        }`}
      >
        <Check className="w-4 h-4 text-[#6EE7B7]" strokeWidth={2.5} />
        <span>{toastText}</span>
      </div>
    </div>
  );
}