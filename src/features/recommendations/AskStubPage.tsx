import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Send } from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { httpsCallable } from 'firebase/functions';
import { motion } from 'framer-motion';
import { functions } from '@/services/firebase/config';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation as useAppLocation } from '@/contexts/LocationContext';
import { ChooseLocationPrompt } from '@/components/location';
import { useMyStubs } from '@/features/journal/useMyStubs';
import { toIsoDay } from '@/features/journal/lib/dates';
import { roadieHistory, type RoadieHistory } from '@/features/journal/lib/roadieHistory';
import { parseReply, type Inline } from './roadieText';

/** Whether this person lets The Roadie see their Showbook. Remembered on this device; off until they turn it on. */
const SHARE_KEY = 'stub:roadie-uses-showbook';

const linkClass = 'text-stub-amber underline underline-offset-4 hover:text-stub-text';

function InlineText({ parts }: { parts: Inline[] }): React.JSX.Element {
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind === 'text') return <span key={i}>{part.text}</span>;
        if (part.kind === 'bold') return <strong key={i} className="font-semibold text-stub-text"><InlineText parts={part.children} /></strong>;
        return part.internal
          ? <Link key={i} to={part.href} className={linkClass}><InlineText parts={part.children} /></Link>
          : (
            <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <InlineText parts={part.children} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          );
      })}
    </>
  );
}

/** A reply from The Roadie: paragraphs and lists, with bold and safe links (see roadieText.ts). */
function RoadieReply({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="space-y-3">
      {parseReply(text).map((block, i) => block.kind === 'list'
        ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {block.items.map((item, j) => <li key={j}><InlineText parts={item} /></li>)}
          </ul>
        )
        : <p key={i}><InlineText parts={block.children} /></p>)}
    </div>
  );
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const SUGGESTED_PROMPTS = [
  "What show should I see this week?",
  "I'm into punk and post-rock. What's coming up?",
  "What's a good date night concert?",
  "I want to discover something new this month",
];

export function AskStubPage(): React.JSX.Element {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { location } = useAppLocation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const { stubs } = useMyStubs();
  const [shareHistory, setShareHistory] = useState(() => {
    try { return localStorage.getItem(SHARE_KEY) === '1'; } catch { return false; }
  });
  function toggleShare(on: boolean): void {
    setShareHistory(on);
    try { localStorage.setItem(SHARE_KEY, on ? '1' : '0'); } catch { /* private browsing */ }
  }
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  async function handleSend(text?: string): Promise<void> {
    const message = text ?? input.trim();
    if (!message || isLoading || !location) return;

    const newMessages: ChatMessage[] = [...messages, { role: 'user', content: message }];
    setMessages(newMessages);
    setInput('');
    setIsLoading(true);

    try {
      const askStub = httpsCallable<
        { messages: ChatMessage[]; location: { city: string; state: string; lat: number; lng: number; radiusMiles: number }; history?: RoadieHistory },
        { response: string }
      >(functions, 'askStub');

      const result = await askStub({
        messages: newMessages,
        location: { city: location.city, state: location.state, lat: location.lat, lng: location.lng, radiusMiles: location.radiusMiles },
        ...(shareHistory && stubs.length > 0 ? { history: roadieHistory(stubs, toIsoDay(new Date())) } : {}),
      });

      setMessages([...newMessages, { role: 'assistant', content: result.data.response }]);
    } catch (err) {
      console.error('The Roadie failed:', err);
      const code = (err as { code?: string }).code ?? '';
      const content = code === 'functions/resource-exhausted'
        ? "That's all the questions I can take from you today. Ask me again tomorrow!"
        : code === 'functions/invalid-argument'
          ? 'That message was too long for me. Try asking in fewer words.'
          : "Sorry, I'm having trouble connecting right now. Try again in a moment!";
      setMessages([...newMessages, { role: 'assistant', content }]);
    } finally {
      setIsLoading(false);
    }
  }

  if (!user) {
    return (
      <div className="px-4 py-8 text-center">
        <p className="text-stub-muted">Sign in to chat with Stub.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)]">
      <Helmet>
        <title>The Roadie — The Stub Live</title>
      </Helmet>

      {/* Header */}
      <div className="px-4 py-3 border-b border-stub-border flex items-center gap-3">
        <button type="button" aria-label="Back" onClick={() => navigate(-1)} className="-ml-1 p-1 text-stub-muted hover:text-stub-text transition-colors">
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <div>
            <h1 className="sb-display sb-print text-4xl text-stub-text">The Roadie</h1>
            <p className="mt-1 font-mono text-xs text-stub-muted">Asks about shows near you</p>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} role="log" aria-live="polite" aria-label="Conversation with The Roadie" className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {!location && <ChooseLocationPrompt purpose="ask about shows near you" />}
        {location && messages.length === 0 && (
          <div className="text-center py-12">
            <h2 className="uppercase font-display font-extrabold text-stub-text text-lg mb-2">What should I see?</h2>
            <p className="text-sm text-stub-muted mb-6 max-w-xs mx-auto">
              Ask me anything about upcoming shows within {location.radiusMiles} miles of {location.city}. I know what's happening and can help you find your next great concert.
            </p>
            <div className="space-y-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => handleSend(prompt)}
                  className="w-full text-left px-4 py-3 bg-stub-surface border-2 border-stub-border-light hover:border-stub-text rounded-lg text-sm text-stub-text
                    hover:border-stub-amber/50 hover:bg-stub-surface transition-colors"
                >
                  <span className="text-stub-amber mr-1.5">✦</span>
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed
              ${msg.role === 'user'
                ? 'bg-stub-amber text-stub-bg rounded-br-md'
                : 'bg-stub-surface border border-stub-border text-stub-text rounded-bl-md'
              }`}
            >
              {msg.role === 'assistant' ? <RoadieReply text={msg.content} /> : <div className="whitespace-pre-wrap">{msg.content}</div>}
            </div>
          </motion.div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-stub-surface border border-stub-border rounded-lg rounded-bl-md px-4 py-3">
              <BrandedSpinner size={16} className="text-stub-amber" />
            </div>
          </div>
        )}
      </div>

      {/* Input: only once there is a place to ask about */}
      {location && <div className="px-4 py-3 border-t border-stub-border bg-stub-bg">
        <label className="mb-2 flex min-h-8 cursor-pointer items-start gap-2 text-sm text-stub-text">
          <input
            type="checkbox"
            checked={shareHistory}
            onChange={(e) => toggleShare(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]"
          />
          <span>
            Use my Showbook for suggestions
            <span className="block text-xs text-stub-muted">
              Sends the acts, genres and venues you have seen, and shows you are going to. Never your notes, photos or who came.
            </span>
          </span>
        </label>
        <form
          onSubmit={(e) => { e.preventDefault(); handleSend(); }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about upcoming shows..."
            aria-label="Your question"
            disabled={isLoading}
            className="flex-1 bg-stub-surface border border-stub-border rounded-md px-4 py-2.5 text-sm text-stub-text
              placeholder:text-stub-muted/50 focus:outline-none focus:border-stub-amber/50 transition-colors
              disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send"
            className="p-2.5 bg-stub-amber text-stub-bg rounded-md hover:bg-stub-amber/90 transition-colors
              disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>}
    </div>
  );
}
