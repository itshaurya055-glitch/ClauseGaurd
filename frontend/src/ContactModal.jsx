import React, { useState, useEffect } from 'react';
import { X, Send, Check } from 'lucide-react';

const MAX_SUBJECT = 120;
const MIN_SUBJECT = 3;
const MAX_MESSAGE = 2000;
const MIN_MESSAGE = 10;

export default function ContactModal({
  isOpen,
  initialSubject,
  currentUser,
  onClose,
  onOpenAuth,
  onToast,
}) {
  const [subject, setSubject] = useState('OpenClause Support');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState(null); // { type: 'success' | 'error', text: string }
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSubject(initialSubject || 'OpenClause Support');
    setStatus(null);
  }, [isOpen, initialSubject]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus(null);

    if (!currentUser) {
      setStatus({ type: 'error', text: 'Please log in to send a support message.' });
      return;
    }
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();
    if (cleanSubject.length < MIN_SUBJECT || cleanSubject.length > MAX_SUBJECT) {
      setStatus({
        type: 'error',
        text: `Subject must be between ${MIN_SUBJECT} and ${MAX_SUBJECT} characters.`,
      });
      return;
    }
    if (cleanMessage.length < MIN_MESSAGE || cleanMessage.length > MAX_MESSAGE) {
      setStatus({
        type: 'error',
        text: `Message must be between ${MIN_MESSAGE} and ${MAX_MESSAGE} characters.`,
      });
      return;
    }

    setSending(true);
    try {
      const res = await fetch('/support', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subject: cleanSubject, message: cleanMessage }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || data.requiresAuth) {
          setStatus({ type: 'error', text: data.error || 'Please log in to send a message.' });
          return;
        }
        setStatus({
          type: 'error',
          text: data.error || 'Could not send your message right now. Please try again later.',
        });
        return;
      }
      setMessage('');
      const okMsg = data.message || 'Your message has been sent. We will reply to your account email.';
      setStatus({ type: 'success', text: okMsg });
      onToast?.('Support message sent');
    } catch {
      setStatus({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0F2A20]/35 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
    >
      <div className="relative w-full max-w-[480px] bg-[#F9F8F4] border border-[#D8DDD6] rounded-[14px] shadow-[0_24px_50px_-16px_rgba(15,42,32,0.28)] overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close contact dialog"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[#6E7678] hover:text-[#122634] hover:bg-[#EDF3EF] transition-colors focus:outline-none"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 sm:p-7 space-y-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#133C2D]/80 font-medium mb-1">
              CONTACT SUPPORT
            </p>
            <h2
              id="contact-modal-heading"
              className="font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
            >
              Send us a <span className="italic text-[#133C2D]">message.</span>
            </h2>
            <p className="text-[13px] text-[#4E585B] mt-1.5">
              {currentUser
                ? 'Replies will be sent to your signed-in account email.'
                : 'Log in to send a message to our support team.'}
            </p>
          </div>

          {status && (
            <div
              role={status.type === 'error' ? 'alert' : 'status'}
              className={`rounded-[8px] px-3.5 py-2.5 text-[12.5px] font-medium border flex items-start gap-2 ${
                status.type === 'error'
                  ? 'bg-[#FDF2F1] border-[#F2C9C5] text-[#9B3A32]'
                  : 'bg-[#EDF3EF] border-[#CFE0D4] text-[#133C2D]'
              }`}
            >
              {status.type === 'success' && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{status.text}</span>
            </div>
          )}

          {!currentUser ? (
            <div className="pt-2 space-y-3">
              <div className="rounded-[8px] bg-white border border-[#E5E4DE] p-4 text-[13px] text-[#4E585B] leading-[1.55]">
                To prevent spam and make sure we can reply securely, please sign in before sending a support message.
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth?.('login');
                }}
                className="btn-primary-hover w-full bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[13.5px] font-medium py-2.5 px-4 rounded-[7px] shadow-sm transition-colors"
              >
                Log in to contact support
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="support-subject" className="text-[12px] font-medium text-[#122634]">
                    Subject
                  </label>
                  <span className="font-mono text-[10.5px] text-[#6E7678]">
                    {subject.length} / {MAX_SUBJECT}
                  </span>
                </div>
                <input
                  id="support-subject"
                  type="text"
                  maxLength={MAX_SUBJECT}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3 py-2 text-[13px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="support-message" className="text-[12px] font-medium text-[#122634]">
                    Your message
                  </label>
                  <span className="font-mono text-[10.5px] text-[#6E7678]">
                    {message.length} / {MAX_MESSAGE}
                  </span>
                </div>
                <textarea
                  id="support-message"
                  rows={5}
                  maxLength={MAX_MESSAGE}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setStatus(null);
                  }}
                  placeholder="Describe your question, feedback, or issue…"
                  className="w-full rounded-[7px] border border-[#D8DDD6] bg-white p-3 text-[13px] leading-[1.55] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D] resize-y"
                />
              </div>

              <button
                id="support-send"
                type="submit"
                disabled={sending}
                className="btn-primary-hover w-full inline-flex items-center justify-center gap-2 bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[13.5px] font-medium py-2.5 px-4 rounded-[7px] shadow-sm transition-colors disabled:opacity-70"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'Sending…' : 'Send message'}</span>
              </button>
            </form>
          )}
        </div>

        <div className="bg-[#EDF3EF]/70 border-t border-[#D8DDD6] px-6 py-3 text-center">
          <p className="text-[11.5px] text-[#6E7678]">
            Sent securely via our server · Limited to 3 messages per hour
          </p>
        </div>
      </div>
    </div>
  );
}
