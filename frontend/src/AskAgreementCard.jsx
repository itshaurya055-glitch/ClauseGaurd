import React, { useState } from 'react';
import { MessageSquare, Lock, Send } from 'lucide-react';

const MAX_QUESTION = 300;
const SUGGESTED_QUESTIONS = [
  'When will my security deposit be refunded?',
  'Can the landlord increase rent mid-term?',
  'What is the notice period for vacating?',
];

export default function AskAgreementCard({ clauses, currentUser, onOpenAuth }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { found, answer, citations, questionsRemaining }

  const askQuestion = async (rawQ) => {
    const q = (rawQ ?? question).trim();
    setError('');
    if (!currentUser) {
      setError('Please log in to ask questions about your agreement.');
      return;
    }
    if (q.length < 3) {
      setError('Please enter a short question (at least 3 characters).');
      return;
    }
    setQuestion(q);
    setLoading(true);
    try {
      const res = await fetch('/ask', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          question: q,
          clauses: clauses.map((c) => ({ text: c.text })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not answer your question right now.');
        return;
      }
      setResult(data);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      id="ask-agreement"
      aria-labelledby="ask-agreement-heading"
      className="mt-8 bg-white border border-[#E5E4DE] rounded-[12px] p-5 sm:p-6 shadow-[0_1px_4px_rgba(0,0,0,0.03)]"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div>
          <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-1">
            ASK YOUR AGREEMENT
          </p>
          <h3
            id="ask-agreement-heading"
            className="font-serif text-[26px] leading-tight text-[#122634] flex items-center gap-2"
          >
            <MessageSquare className="w-5 h-5 text-[#133C2D]" />
            <span>Ask a question about these clauses</span>
          </h3>
        </div>
        {result && typeof result.questionsRemaining === 'number' && (
          <span className="font-mono text-[11px] text-[#6E7678] whitespace-nowrap">
            {result.questionsRemaining} left this hour
          </span>
        )}
      </div>

      {/* Prominent LLM Privacy Notice */}
      <div className="rounded-[8px] bg-[#E5EEE8]/75 border border-[#CFE0D4] px-3.5 py-2.5 mb-4 flex items-start gap-2.5 text-[12px] text-[#35594B] leading-[1.5]">
        <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#133C2D]" />
        <span>
          <strong>Privacy notice:</strong> Your question and relevant clause text are sent to an{' '}
          <strong>external LLM API</strong> to draft an answer grounded only in these clauses.
          Remove personal details first. Information only, <strong>not legal advice</strong>.
        </span>
      </div>

      {!currentUser ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[8px] bg-[#F9F8F4] border border-[#E5E4DE] px-4 py-3.5">
          <p className="text-[13px] text-[#4E585B]">
            Log in to ask questions and get answers citing exact clause numbers.
          </p>
          <button
            type="button"
            onClick={() => onOpenAuth?.('login')}
            className="btn-primary-hover shrink-0 bg-[#133C2D] text-white text-[13px] font-medium px-4 py-2 rounded-[6px] shadow-sm focus:outline-none"
          >
            Log in to ask
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion();
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              id="ask-input"
              type="text"
              maxLength={MAX_QUESTION}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                setError('');
              }}
              placeholder="Ask about deposits, notice, rent increase, repairs…"
              className="flex-1 rounded-[7px] border border-[#D8DDD6] bg-[#F9F8F4]/70 px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
            />
            <button
              id="ask-submit"
              type="submit"
              disabled={loading || clauses.length === 0}
              className="btn-primary-hover inline-flex items-center justify-center gap-2 bg-[#133C2D] text-white text-[13.5px] font-medium px-5 py-2.5 rounded-[7px] shadow-sm disabled:opacity-65 whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>{loading ? 'Checking…' : 'Ask'}</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => askQuestion(q)}
                className="text-[11.5px] font-medium px-3 py-1 rounded-full bg-[#F3F2ED] hover:bg-[#EDF3EF] border border-[#D8DDD6] text-[#122634] transition-colors disabled:opacity-60"
              >
                {q}
              </button>
            ))}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-[8px] bg-[#FDF2F1] border border-[#F2C9C5] px-3.5 py-2.5 text-[12.5px] font-medium text-[#9B3A32]"
            >
              {error}
            </div>
          )}

          {result && (
            <div
              id="ask-answer"
              className={`rounded-[10px] border p-4 space-y-2.5 ${
                result.found
                  ? 'bg-[#F9F8F4] border-[#CFE0D4]'
                  : 'bg-[#FCF4E3]/65 border-[#EADBB8]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-[5px] text-[11px] font-semibold ${
                    result.found
                      ? 'bg-[#E3EFE6] text-[#1D5E3A]'
                      : 'bg-[#F8EED8] text-[#9A6300]'
                  }`}
                >
                  {result.found ? 'Found in clauses' : 'Not found in provided clauses'}
                </span>
              </div>

              <p className="text-[13.5px] leading-[1.6] text-[#122634]">{result.answer}</p>

              {Array.isArray(result.citations) && result.citations.length > 0 && (
                <div className="pt-2 border-t border-[#E5E4DE] space-y-1.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E7678]">
                    Cited clauses
                  </p>
                  {result.citations.map((cite) => (
                    <p key={cite.number} className="text-[12px] text-[#4E585B] leading-[1.5]">
                      <span className="font-semibold text-[#133C2D]">
                        Clause {String(cite.number).padStart(2, '0')}:
                      </span>{' '}
                      “{cite.excerpt}”
                    </p>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-[#6E7678]">
                Grounded strictly in the uploaded clauses. Information only, not legal advice.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
