/* src/pages/Game.tsx */
import { useEffect, useState, useRef, useCallback, type CSSProperties } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertContext';
import { audioService } from '../services/audioService';
import './Game.css';

interface GamePrompt {
  id: number;
  mode: string;
  title: string;
  content: string;
  type: string;
  duration_seconds: number;
}

interface GamePlayer {
  alias: string;
  role: string;
  user_id: number;
  username: string;
  has_answered: boolean;
  has_voted: boolean;
}

interface GameSettings {
  rounds: number;
  answer_duration: number;
  voting_duration: number;
  min_players: number;
  max_players: number;
}

interface GameSession {
  id: number;
  room_id: string;
  mode: string;
  status: string;
  current_round: number;
  current_phase: string;
  settings: GameSettings;
  round_id: number;
  round_type?: string | null;
  duration_seconds: number;
  time_left: number;
  answered_count: number;
  has_answered: boolean;
  voted_count: number;
  has_voted: boolean;
  voted_answer_id: number | null;
  prompt: GamePrompt | null;
  players: GamePlayer[];
}

interface VoteAnswer {
  id: number;
  answer_text: string;
  alias: string;
  is_mine: boolean;
}

interface GameMessage {
  id?: number;
  player_id: number;
  alias: string;
  username?: string;
  message: string;
  message_type: string;
  created_at: string;
}

interface RoundResultAnswer {
  id: number;
  player_id: number;
  answer_text: string;
  alias: string;
  username: string;
  vote_count?: number;
}

interface VoteTotal {
  player_id: number;
  alias: string;
  username: string;
  vote_count: number;
}

interface RoundOutcome {
  aiPlayer: { player_id: number; alias: string; username: string } | null;
  mostVotedPlayers: Array<{
    player_id: number;
    alias: string;
    username: string;
    vote_count: number;
    is_ai: number;
  }>;
  mostVotedPlayerId: number | null;
  maxVotes: number;
  aiDetected: boolean;
  humansWinRound: boolean;
  aiWinsRound: boolean;
  correctHumanVotes: number;
  masterVerdict?: {
    suspect_answer_id: number | null;
    suspect_player_id: number | null;
    suspect_alias: string | null;
    reason: string;
  } | null;
}

interface FinalSummary {
  totalRounds: number;
  humanRounds: number;
  aiRounds: number;
  winner: 'humans' | 'ai';
}

interface RoundResult {
  roundNumber: number;
  answers: RoundResultAnswer[];
  outcome?: RoundOutcome;
  cumulativeVotes?: VoteTotal[];
}

const PHASE_LABEL: Record<string, string> = {
  answering: 'Fase de Respuestas',
  voting: 'Fase de Votación',
  results: 'Resultados de Ronda',
  finished: 'Partida Terminada',
};

const MODE_LABEL: Record<string, string> = {
  libre: 'Modo Libre',
  interrogatorio: 'Modo Interrogatorio',
  pulso_humano: 'Pulso Humano',
};

const ROUND_TYPE_LABEL: Record<string, string> = {
  pregunta: 'Pregunta de la ronda',
  debate: 'Debate',
  interrogatorio: 'Pregunta directa',
  sospecha: 'Sospecha',
  creatividad: 'Creatividad',
  ia_generado: 'Pregunta generada',
  complete_phrase: 'Completa la frase',
  quick_decision: 'Elige rapido',
  story_completion: 'Historia incompleta',
};

const VOTE_LABEL: Record<string, string> = {
  libre: '¿Quién crees que era la IA?',
  interrogatorio: '¿Quién crees que respondió como IA?',
  pulso_humano: '¿Quién te pareció menos humano?',
};

const VOTE_HINT: Record<string, string> = {
  libre: 'Elige la respuesta del jugador que crees que intentaba pasar como humano. La IA se revela al final.',
  interrogatorio: 'Analiza las respuestas y marca a quien haya respondido de forma mas artificial. La IA se revela al final.',
  pulso_humano: 'Elige la respuesta del jugador que te parezca menos humano. La IA se revela al final.',
};

const MAX_CHARS = 500;
const GAME_GUIDE_STORAGE_PREFIX = 'turing_arena_room_starts_';
const PREPARE_DURATION_MS = 5000;
const FIRST_GAME_GUIDE = 'Para tener una buena experiencia, responde de forma honesta, clara y con sentido. Evita respuestas vagas o hechas solo para salir del paso.';
const RETURNING_GAME_GUIDES = [
  'Recuerda responder con intención y contexto. Las respuestas vagas hacen más fácil detectar patrones falsos.',
  'Nueva partida, mismo reto: responde claro, natural y con una idea completa.',
  'Intenta contestar como lo harías en una conversación real, no solo por llenar el espacio.',
];
const ROUND_GUIDES = [
  'Responde claro y con sentido. Las respuestas vagas arruinan la detección.',
  'Evita respuestas de relleno; una idea breve pero real ayuda más.',
  'Contesta con contexto, aunque sea corto. Eso hace más justa la partida.',
  'No respondas al azar: mientras más humano sea el grupo, mejor funciona el juego.',
];

function pickGuide(list: string[], salt = 0) {
  return list[Math.abs(Math.floor(Date.now() / 1000) + salt) % list.length];
}

export default function GamePage() {
  const { code } = useParams<{ code: string }>();
  const { token, user } = useAuth();
  const { notify } = useAlerts();
  const navigate = useNavigate();

  const [session, setSession] = useState<GameSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayPhase, setDisplayPhase] = useState<string>('answering');
  const [timeLeft, setTimeLeft] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [totalPlayers, setTotalPlayers] = useState(0);
  const [answeredAliases, setAnsweredAliases] = useState<Set<string>>(new Set());
  const [hasAnswered, setHasAnswered] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [chatMessages, setChatMessages] = useState<GameMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [voteAnswers, setVoteAnswers] = useState<VoteAnswer[]>([]);
  const [hasVoted, setHasVoted] = useState(false);
  const [votedAnswerId, setVotedAnswerId] = useState<number | null>(null);
  const [votedCount, setVotedCount] = useState(0);
  const [votingAliases, setVotingAliases] = useState<Set<string>>(new Set());
  const [submittingVote, setSubmittingVote] = useState(false);

  const [roundResults, setRoundResults] = useState<RoundResult | null>(null);
  const [myRoundVotes, setMyRoundVotes] = useState<number | null>(null);
  const [nextStepCountdown, setNextStepCountdown] = useState<number | null>(null);
  const [finalVoteTotals, setFinalVoteTotals] = useState<VoteTotal[]>([]);
  const [finalSummary, setFinalSummary] = useState<FinalSummary | null>(null);
  const [returnCountdown, setReturnCountdown] = useState(15);
  const [aiReveal, setAiReveal] = useState<{ alias: string } | null>(null);
  const [revealCountdown, setRevealCountdown] = useState(5);
  const [prepareMessage, setPrepareMessage] = useState(FIRST_GAME_GUIDE);
  const [prepareTitle, setPrepareTitle] = useState('Preparando partida');
  const [prepareDurationMs, setPrepareDurationMs] = useState(PREPARE_DURATION_MS);
  const [prepareKey, setPrepareKey] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const returnTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const guidedSessionsRef = useRef<Set<number>>(new Set());
  const chatListRef = useRef<HTMLDivElement | null>(null);

  const api = useCallback(async (path: string, opts?: RequestInit) => {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts?.headers || {}) },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error');
    return data;
  }, [token]);

  const loadSession = useCallback(async () => {
    if (!code) return;
    try {
      const data = await api(`/api/game/rooms/${code}/session`);
      if (!data.session) { navigate('/lobby'); return; }
      const s: GameSession = data.session;
      setSession(s);
      setDisplayPhase(s.current_phase);
      setTimeLeft(s.time_left ?? s.duration_seconds);
      setAnsweredCount(s.answered_count ?? 0);
      setTotalPlayers(s.players.length);
      setHasAnswered(s.has_answered ?? false);
      setAnsweredAliases(new Set(s.players.filter(p => p.has_answered).map(p => p.alias)));
      setHasVoted(s.has_voted ?? false);
      setVotedAnswerId(s.voted_answer_id ?? null);
      setVotedCount(s.voted_count ?? 0);
      setVotingAliases(new Set(s.players.filter(p => p.has_voted).map(p => p.alias)));
    } catch {
      navigate('/lobby');
    } finally {
      setLoading(false);
    }
  }, [api, code, navigate]);

  const loadVoteAnswers = useCallback(async () => {
    if (!code) return;
    try {
      const data = await api(`/api/game/rooms/${code}/answers`);
      setVoteAnswers(data.answers ?? []);
      setHasVoted(data.has_voted ?? false);
      setVotedAnswerId(data.voted_answer_id ?? null);
    } catch {}
  }, [api, code]);

  const loadChatMessages = useCallback(async () => {
    if (!code) return;
    try {
      const data = await api(`/api/game/rooms/${code}/messages`);
      setChatMessages(data.messages ?? []);
    } catch {}
  }, [api, code]);

  useEffect(() => { loadSession(); }, [loadSession]);

  useEffect(() => {
    if (!session?.id || !code || displayPhase !== 'preparing') return;

    if (session.current_round <= 1) {
      if (guidedSessionsRef.current.has(session.id)) return;
      guidedSessionsRef.current.add(session.id);
      const key = `${GAME_GUIDE_STORAGE_PREFIX}${code}`;
      const starts = Number(sessionStorage.getItem(key) || '0');
      setPrepareTitle(starts <= 0 ? 'Preparando partida' : 'Nueva partida');
      setPrepareMessage(starts <= 0 ? FIRST_GAME_GUIDE : pickGuide(RETURNING_GAME_GUIDES, session.id));
      sessionStorage.setItem(key, String(starts + 1));
    } else {
      setPrepareTitle(`Preparando ronda ${session.current_round}`);
      setPrepareMessage(pickGuide(ROUND_GUIDES, session.current_round));
    }

    setPrepareDurationMs(PREPARE_DURATION_MS);
    setPrepareKey(key => key + 1);
  }, [session?.id, session?.current_round, displayPhase, code]);

  useEffect(() => {
    if (displayPhase === 'voting') loadVoteAnswers();
  }, [displayPhase, loadVoteAnswers]);

  useEffect(() => {
    if (session?.mode === 'libre' && displayPhase === 'answering') loadChatMessages();
  }, [session?.mode, displayPhase, loadChatMessages]);

  useEffect(() => {
    if (displayPhase !== 'answering' || session?.mode !== 'libre') return;
    const el = chatListRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [chatMessages, displayPhase, session?.mode]);

  // Countdown automático al finalizar la partida
  useEffect(() => {
    if (displayPhase !== 'finished') return;
    setReturnCountdown(15);
    returnTimerRef.current = setInterval(() => {
      setReturnCountdown(prev => {
        if (prev <= 1) {
          clearInterval(returnTimerRef.current!);
          navigate(`/lobby?return=${code}`);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => { if (returnTimerRef.current) clearInterval(returnTimerRef.current); };
  }, [displayPhase, code, navigate]);

  useEffect(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (!session || (session.current_phase !== 'answering' && session.current_phase !== 'voting')) return;

    timerRef.current = setInterval(() => {
      setTimeLeft(prev => (prev <= 1 ? (clearInterval(timerRef.current!), 0) : prev - 1));
    }, 1000);

    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [session?.id, session?.current_phase, session?.round_id]);

  useEffect(() => {
    if (timeLeft !== 0 || (displayPhase !== 'answering' && displayPhase !== 'voting')) return;
    const timers = [450, 1400, 2800].map(delay => setTimeout(loadSession, delay));
    return () => timers.forEach(clearTimeout);
  }, [timeLeft, displayPhase, loadSession]);

  useEffect(() => {
    if (!code) return;
    const socket = io({ path: '/socket.io' });
    socketRef.current = socket;
    socket.emit('room:join', { roomCode: code, username: user?.username, userId: user?.id });

    socket.on('game:answer_submitted', ({ answeredCount: ac, totalCount: tc, playerAlias }: {
      answeredCount: number; totalCount: number; playerAlias: string;
    }) => {
      setAnsweredCount(ac);
      setTotalPlayers(tc);
      setAnsweredAliases(prev => new Set([...prev, playerAlias]));
    });

    socket.on('game:chat_message', ({ message }: { message: GameMessage }) => {
      setChatMessages(prev => [...prev, message]);
      if (message.player_id !== user?.id) {
        audioService.playSfx(message.message_type === 'ai' ? 'aiMessage' : 'success');
      }
    });

    socket.on('game:voting_started', () => {
      audioService.startScene('voting');
      audioService.playSfx('start');
      setMyRoundVotes(null);
      setDisplayPhase('voting');
      loadVoteAnswers();
      loadSession();
    });

    socket.on('game:vote_submitted', ({ votedCount: vc, totalCount: tc, playerAlias }: {
      votedCount: number; totalCount: number; playerAlias: string;
    }) => {
      setVotedCount(vc);
      setTotalPlayers(tc);
      setVotingAliases(prev => new Set([...prev, playerAlias]));
    });

    socket.on('game:round_results', ({ roundNumber, answers, outcome, cumulativeVotes, nextStepInSeconds }: {
      roundNumber: number; answers: RoundResultAnswer[]; outcome?: RoundOutcome; cumulativeVotes?: VoteTotal[]; nextStepInSeconds?: number;
    }) => {
      audioService.playSfx('result');
      setRoundResults({ roundNumber, answers, outcome, cumulativeVotes });
      setNextStepCountdown(nextStepInSeconds ?? 8);
      setDisplayPhase('results');
    });

    socket.on('game:round_private_result', ({ receivedVotes }: { receivedVotes: number }) => {
      setMyRoundVotes(receivedVotes ?? 0);
    });

    socket.on('game:round_prepare', ({ roundNumber, durationSeconds }: {
      roundNumber: number; durationSeconds?: number;
    }) => {
      audioService.startScene('game');
      audioService.playSfx('start');
      setPrepareTitle(`Preparando ronda ${roundNumber}`);
      setPrepareMessage(pickGuide(ROUND_GUIDES, roundNumber));
      setPrepareDurationMs((durationSeconds ?? 5) * 1000);
      setPrepareKey(key => key + 1);
      setDisplayPhase('preparing');
      setNextStepCountdown(null);
    });

    socket.on('game:next_round', () => {
      audioService.startScene('game');
      audioService.playSfx('start');
      setAnswerText('');
      setChatText('');
      setChatMessages([]);
      setHasAnswered(false);
      setAnsweredAliases(new Set());
      setAnsweredCount(0);
      setHasVoted(false);
      setVotedAnswerId(null);
      setVoteAnswers([]);
      setVotedCount(0);
      setVotingAliases(new Set());
      setRoundResults(null);
      setMyRoundVotes(null);
      setNextStepCountdown(null);
      loadSession();
    });

    socket.on('game:finished', ({ aiReveal: reveal, finalSummary: summary, cumulativeVotes }: {
      aiReveal?: { alias: string };
      finalSummary?: FinalSummary;
      cumulativeVotes?: VoteTotal[];
    }) => {
      setFinalVoteTotals(cumulativeVotes || []);
      setFinalSummary(summary ?? null);
      if (reveal?.alias) {
        setAiReveal(reveal);
        setDisplayPhase('reveal');
      } else {
        audioService.playSfx('result');
        setDisplayPhase('finished');
      }
    });

    socket.on('game:return_to_lobby', () => navigate(`/lobby?return=${code}`));

    return () => { socket.disconnect(); };
  }, [code, user?.username, loadSession, loadVoteAnswers, navigate]);

  useEffect(() => {
    if (displayPhase !== 'reveal') return;
    audioService.startScene('reveal');
    audioService.playSfx('reveal');
    audioService.playSfx('countdown');
    setRevealCountdown(5);
    let finishTimer: ReturnType<typeof setTimeout> | null = null;
    const iv = setInterval(() => {
      setRevealCountdown(c => {
        if (c <= 1) {
          clearInterval(iv);
          audioService.playSfx(finalSummary?.winner === 'humans' ? 'revealWin' : 'revealLoss');
          finishTimer = setTimeout(() => setDisplayPhase('finished'), 4500);
          return 0;
        }
        audioService.playSfx('countdown');
        return c - 1;
      });
    }, 1000);
    return () => {
      clearInterval(iv);
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [displayPhase, finalSummary?.winner]);

  useEffect(() => {
    if (displayPhase !== 'results' || nextStepCountdown === null) return;
    const iv = setInterval(() => {
      setNextStepCountdown(value => {
        if (value === null) return null;
        if (value <= 1) {
          clearInterval(iv);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [displayPhase, nextStepCountdown !== null, roundResults?.roundNumber]);

  useEffect(() => {
    if (displayPhase === 'reveal') return;
    if (displayPhase === 'voting') audioService.startScene('voting');
    else if (displayPhase === 'results' || displayPhase === 'finished') audioService.startScene('results');
    else audioService.startScene('game');
  }, [displayPhase]);

  useEffect(() => {
    if (!session || (displayPhase !== 'answering' && displayPhase !== 'voting')) {
      audioService.setUrgency(0);
      return;
    }
    const duration = Math.max(1, session.duration_seconds || 1);
    const elapsedRatio = 1 - Math.max(0, Math.min(1, timeLeft / duration));
    const urgency = Math.max(0, (elapsedRatio - 0.45) / 0.55);
    audioService.setUrgency(urgency);
    return () => audioService.setUrgency(0);
  }, [displayPhase, session?.duration_seconds, session?.round_id, timeLeft]);

  async function submitAnswer() {
    if (!answerText.trim() || !code) return;
    audioService.playSfx('send');
    setSubmitting(true);
    try {
      const data = await api(`/api/game/rooms/${code}/answers`, {
        method: 'POST',
        body: JSON.stringify({ answer_text: answerText.trim() }),
      });
      setHasAnswered(true);
      setAnsweredCount(data.answeredCount);
      setTotalPlayers(data.totalCount);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al enviar respuesta', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitChatMessage() {
    if (!chatText.trim() || !code || sendingChat) return;
    audioService.playSfx('send');
    setSendingChat(true);
    try {
      await api(`/api/game/rooms/${code}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: chatText.trim() }),
      });
      setChatText('');
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Error al enviar mensaje';
      if (message.toLowerCase().includes('chat no esta abierto') || message.toLowerCase().includes('fase')) {
        loadSession();
        notify('El chat ya cerró y la partida cambió de fase.', 'info');
      } else {
        notify(message, 'error');
      }
    } finally {
      setSendingChat(false);
    }
  }

  async function submitVote(answerId: number) {
    if (!code || submittingVote) return;
    audioService.playSfx('vote');
    setSubmittingVote(true);
    try {
      const data = await api(`/api/game/rooms/${code}/votes`, {
        method: 'POST',
        body: JSON.stringify({ answer_id: answerId }),
      });
      setHasVoted(true);
      setVotedAnswerId(data.voted_answer_id ?? answerId);
      setVotedCount(data.votedCount);
      setTotalPlayers(data.totalCount);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Error al votar', 'error');
    } finally {
      setSubmittingVote(false);
    }
  }

  if (loading) {
    return (
      <div className="game-shell">
        <div className="game-bg" />
        <div className="game-loading">
          <div className="game-spinner" />
          <span>Cargando partida...</span>
        </div>
      </div>
    );
  }


  /* PANTALLA REVELACION IA */
  if (displayPhase === 'reveal' && aiReveal) {
    const humansWon = finalSummary?.winner === 'humans';
    return (
      <div className="game-shell">
        <div className="game-bg" />
        <nav className="game-nav">
          <div className="game-nav-left"><span className="game-logo">THE TURING ARENA</span></div>
        </nav>
        <main className="game-main game-view-enter">
          <div className={`game-reveal-card ${revealCountdown <= 0 ? (humansWon ? 'humans-win' : 'ai-win') : ''}`}>
            <div className="game-reveal-kicker">REVELACIÓN</div>
            {revealCountdown > 0 ? (
              <>
                <div className="game-reveal-headline">Revelación final</div>
                <div key={revealCountdown} className="game-reveal-count">{revealCountdown}</div>
                <div className="game-reveal-desc">Cerrando votación y preparando resultado...</div>
              </>
            ) : (
              <>
                <div className="game-reveal-headline">
                  {humansWon ? 'Los humanos ganaron' : 'La IA Jugadora ha ganado'}
                </div>
                <div className="game-reveal-desc">
                  {humansWon
                    ? 'La IA Jugadora no logró hacerse pasar por humano.'
                    : 'Los humanos no lograron detectarla.'}
                </div>
                <div className="game-reveal-timer">Mostrando tabla final...</div>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  if (displayPhase === 'finished') {
    return (
      <div className="game-shell">
        <div className="game-bg" />
        <nav className="game-nav">
          <div className="game-nav-left">
            <span className="game-logo">THE TURING ARENA</span>
          </div>
          <div className="game-nav-right">
            <span className="game-user-pill">
              {user?.username}
            </span>
          </div>
        </nav>
        <main className="game-main game-view-enter">
          <div className="game-finished-card">
            <div className="game-finished-title">
              {finalSummary?.winner === 'humans' ? 'Ganaron los humanos' : 'Ganó la IA'}
            </div>
            <div className="game-final-summary-card">
              <span>{finalSummary?.winner === 'humans' ? 'La IA Jugadora no logró pasar' : 'La IA Jugadora pasó desapercibida'}</span>
              <strong>{finalSummary?.winner === 'humans' ? 'Humanos ganan' : 'IA gana'}</strong>
            </div>
            <div className="game-vote-total-panel is-final">
              <div className="game-vote-total-title">Votos recibidos en la partida</div>
              {finalVoteTotals.length > 0 ? finalVoteTotals.map(v => (
                <div key={v.player_id} className={`game-vote-total-row ${v.player_id === user?.id ? 'is-me' : ''}`}>
                  <span>{v.alias}</span>
                  <strong>{v.vote_count}</strong>
                </div>
              )) : (
                <p className="game-empty-msg">Sin votos registrados</p>
              )}
            </div>
          </div>
          <div className="game-return-row">
            <button
              className="game-return-btn"
              onClick={() => { audioService.playSfx('click'); clearInterval(returnTimerRef.current!); navigate(`/lobby?return=${code}`); }}
            >
              Volver a la sala
            </button>
            <span className="game-return-countdown">
              Regresando en {returnCountdown}s...
            </span>
          </div>
        </main>
      </div>
    );
  }

  if (!session) return null;

  if (displayPhase === 'preparing') {
    return (
      <div className="game-shell">
        <div className="game-bg" />
        <nav className="game-nav">
          <div className="game-nav-left">
            <span className="game-logo">THE TURING ARENA</span>
            <span className={`game-mode-pill mode-${session.mode}`}>
              {MODE_LABEL[session.mode] ?? session.mode}
            </span>
          </div>
          <div className="game-nav-right">
            <span className="game-round-pill">
              {session.mode === 'libre' ? 'Conversacion unica' : `Ronda ${session.current_round} / ${session.settings.rounds}`}
            </span>
            <span className="game-user-pill">{user?.username}</span>
          </div>
        </nav>
        <main className="game-main game-prepare-main game-view-enter">
          <section
            key={prepareKey}
            className="game-prepare-card"
            style={{ '--prepare-duration': `${prepareDurationMs}ms` } as CSSProperties}
            aria-live="polite"
          >
            <div className="game-prepare-kicker">BUENA PARTIDA</div>
            <h1>{prepareTitle}</h1>
            <p>{prepareMessage}</p>
            <div className="game-prepare-track" aria-hidden="true">
              <div className="game-prepare-fill" />
            </div>
            <div className="game-prepare-meta">Cargando ronda...</div>
          </section>
        </main>
      </div>
    );
  }

  const timerPct = session.duration_seconds > 0 ? (timeLeft / session.duration_seconds) * 100 : 0;
  const timerDanger = timerPct <= 25 && timeLeft > 0;
  const timerWarning = timerPct <= 55 && timerPct > 25;
  const timerCritical = timerPct <= 12 && timeLeft > 0;
  const timerOut = timeLeft === 0;
  const charsLeft = MAX_CHARS - answerText.length;
  const showTimer = displayPhase === 'answering' || displayPhase === 'voting';
  const isLibreChat = session.mode === 'libre';
  const phaseLabel = isLibreChat && displayPhase === 'answering' ? 'Chat Libre' : (PHASE_LABEL[displayPhase] ?? displayPhase);
  const chatAliases = new Set(chatMessages.map(m => m.alias));
  const promptType = session.prompt?.type || session.round_type || 'pregunta';
  const promptTypeLabel = ROUND_TYPE_LABEL[promptType] ?? 'Pregunta de la ronda';
  const voteLabel = VOTE_LABEL[session.mode] ?? '¿Quién crees que era la IA?';
  const playersPanel = (
    <div className="game-players-panel">
      <div className="game-players-header">
        Jugadores -{' '}
        {isLibreChat && displayPhase === 'answering'
          ? <><span>{chatAliases.size}/{totalPlayers}</span><span className="game-players-sub"> conversaron</span></>
          : displayPhase === 'voting'
          ? <><span>{votedCount}/{totalPlayers}</span><span className="game-players-sub"> votaron</span></>
          : <><span>{answeredCount}/{totalPlayers}</span><span className="game-players-sub"> respondieron</span></>
        }
      </div>
      <div className="game-players-list">
        {session.players.map((p, i) => {
          const isMe = p.user_id === user?.id;
          const active = isLibreChat && displayPhase === 'answering'
            ? chatAliases.has(p.alias)
            : displayPhase === 'voting'
            ? votingAliases.has(p.alias)
            : answeredAliases.has(p.alias);
          return (
            <div
              key={i}
              className={`game-player-chip ${isMe ? 'is-me' : ''} ${active ? 'answered' : ''}`}
            >
              <span className={`game-player-dot ${active ? 'answered' : ''}`} />
              <span className="game-player-alias">{p.alias}</span>
              {p.role === 'host' && <span className="game-player-badge host">HOST</span>}
              {isMe && <span className="game-player-badge me">TÚ</span>}
              {active && <span className="game-player-badge done">{isLibreChat && displayPhase === 'answering' ? 'CHAT' : 'OK'}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="game-shell">
      <div className="game-bg" />

      <nav className="game-nav">
        <div className="game-nav-left">
          <span className="game-logo">THE TURING ARENA</span>
          <span className={`game-mode-pill mode-${session.mode}`}>
            {MODE_LABEL[session.mode] ?? session.mode}
          </span>
        </div>
        <div className="game-nav-right">
          <span className="game-round-pill">
            {session.mode === 'libre' ? 'Conversacion unica' : `Ronda ${session.current_round} / ${session.settings.rounds}`}
          </span>
          <span className="game-user-pill">
            {user?.username}
          </span>
        </div>
      </nav>

      <main className={`game-main game-view-enter phase-${displayPhase} ${isLibreChat && displayPhase === 'answering' ? 'game-main-libre' : ''}`}>

        <div className="game-phase-row">
          <div className="game-phase-badge">
            {phaseLabel}
          </div>
          <div className="game-room-pill">SALA: {code}</div>
        </div>

        {showTimer && (
          <div key={`${session.round_id}-${displayPhase}-timer`} className={`game-timer ${timerWarning ? 'warning' : ''} ${timerDanger ? 'danger' : ''} ${timerCritical ? 'critical' : ''} ${timerOut ? 'out' : ''}`}>
            <div className="game-timer-number">
              {timerOut ? 'TIEMPO' : timeLeft}
            </div>
            <div className="game-timer-track">
              <div className="game-timer-fill" style={{ width: `${timerPct}%` }} />
            </div>
          </div>
        )}

        {session.prompt && displayPhase !== 'results' && !(isLibreChat && displayPhase === 'answering') && (
          <div key={`${session.round_id}-${promptType}`} className="game-prompt-card">
            <div className="game-prompt-type">{promptTypeLabel}</div>
            <p className="game-prompt-content">{session.prompt.content}</p>
          </div>
        )}

        {/* ANSWERING */}
        {displayPhase === 'answering' && (
          <div key={`${session.round_id}-answering`} className={isLibreChat ? 'game-libre-layout' : 'game-answer-area'}>
            {isLibreChat && session.prompt && (
              <div className="game-libre-left">
                <div className="game-prompt-card game-libre-prompt-card">
                  <div className="game-prompt-type">{promptTypeLabel}</div>
                  <p className="game-prompt-content">{session.prompt.content}</p>
                </div>
                {playersPanel}
              </div>
            )}
            {isLibreChat ? (
              <div className="game-answer-area game-libre-chat-area">
                <div className="game-chat-panel">
                <div className="game-answer-label">Chat libre de la ronda</div>
                <div className="game-chat-list" ref={chatListRef}>
                  {chatMessages.length === 0 && (
                    <div className="game-chat-empty">Todavia no hay mensajes. Rompe el hielo.</div>
                  )}
                  {chatMessages.map((m, i) => (
                    <div
                      key={m.id ?? `${m.player_id}-${m.created_at}-${i}`}
                      className={`game-chat-message ${m.player_id === user?.id ? 'is-me' : ''}`}
                    >
                      <span className="game-chat-alias">{m.alias}</span>
                      <p>{m.message}</p>
                    </div>
                  ))}
                </div>
                <div className="game-chat-compose">
                  <input
                    className="game-chat-input"
                    value={chatText}
                    onChange={e => setChatText(e.target.value.substring(0, 260))}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        submitChatMessage();
                      }
                    }}
                    placeholder="Escribe un mensaje corto..."
                    disabled={sendingChat || timerOut}
                  />
                  <button
                    className="game-submit-btn game-chat-send"
                    onClick={submitChatMessage}
                    disabled={sendingChat || !chatText.trim() || timerOut}
                  >
                    {sendingChat ? '...' : 'Enviar'}
                  </button>
                </div>
                <div className="game-answer-footer">
                  <span className={`game-char-count ${260 - chatText.length < 30 ? 'warn' : ''}`}>
                    {260 - chatText.length} caracteres restantes
                  </span>
                </div>
                <div className="game-chat-note">
                  Cuando termine el tiempo, el chat se cerrara y votaran por quien creen que era la IA.
                </div>
              </div>
              </div>
            ) : hasAnswered ? (
              <div className="game-answer-sent">
                <span className="game-answer-sent-icon">OK</span>
                <div>
                  <div className="game-answer-sent-title">¡Respuesta enviada!</div>
                  <div className="game-answer-sent-sub">Esperando a los demás jugadores...</div>
                </div>
              </div>
            ) : (
              <>
                <div className="game-answer-label">Tu respuesta</div>
                <textarea
                  className="game-answer-input"
                  placeholder="Escribe tu respuesta aquí..."
                  value={answerText}
                  onChange={e => setAnswerText(e.target.value.substring(0, MAX_CHARS))}
                  disabled={submitting || timerOut}
                  rows={4}
                />
                <div className="game-answer-footer">
                  <span className={`game-char-count ${charsLeft < 50 ? 'warn' : ''}`}>
                    {charsLeft} caracteres restantes
                  </span>
                  <button
                    className="game-submit-btn"
                    onClick={submitAnswer}
                    disabled={submitting || !answerText.trim() || timerOut}
                  >
                    {submitting ? 'Enviando...' : 'Enviar respuesta'}
                  </button>
                </div>
              </>
            )}
            {!isLibreChat && (
              <div className="game-answer-progress">
                <div className="game-progress-bar">
                  <div
                    className="game-progress-fill"
                    style={{ width: totalPlayers > 0 ? `${(answeredCount / totalPlayers) * 100}%` : '0%' }}
                  />
                </div>
                <span className="game-progress-label">
                  {answeredCount} de {totalPlayers} jugadores respondieron
                </span>
              </div>
            )}
          </div>
        )}

        {/* VOTING */}
        {displayPhase === 'voting' && (
          <div key={`${session.round_id}-voting`} className="game-vote-area">
            <div className="game-answer-label">
              {hasVoted ? 'Tu sospecha fue registrada' : voteLabel}
            </div>
            <p className="game-vote-hint">
              {VOTE_HINT[session.mode] ?? VOTE_HINT.libre}
            </p>
            <div className="game-vote-list">
              {voteAnswers.length === 0 && (
                <div className="game-vote-empty">Cargando respuestas...</div>
              )}
              {voteAnswers.map(a => (
                <div
                  key={a.id}
                  className={`game-vote-card ${votedAnswerId === a.id ? 'selected' : ''} ${a.is_mine ? 'mine' : ''}`}
                >
                  <div className="game-vote-card-header">
                    <span className="game-vote-alias">{a.alias}</span>
                    {a.is_mine && <span className="game-vote-mine-badge">Tu respuesta</span>}
                    {votedAnswerId === a.id && <span className="game-vote-check">Votaste</span>}
                  </div>
                  <p className="game-vote-text">{a.answer_text}</p>
                  {!a.is_mine && !hasVoted && (
                    <button
                      className="game-vote-btn"
                      onClick={() => submitVote(a.id)}
                      disabled={submittingVote}
                    >
                      {submittingVote ? '...' : (session.mode === 'libre' ? 'Votar por este jugador' : 'Sospechar de esta')}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="game-answer-progress">
              <div className="game-progress-bar">
                <div
                  className="game-progress-fill"
                  style={{ width: totalPlayers > 0 ? `${(votedCount / totalPlayers) * 100}%` : '0%' }}
                />
              </div>
              <span className="game-progress-label">
                {votedCount} de {totalPlayers} jugadores votaron
              </span>
            </div>
          </div>
        )}

        {/* RESULTS */}
        {displayPhase === 'results' && roundResults && (
          <div key={`${session.round_id}-results`} className="game-results-area">
            <div className="game-results-title">
              {session.mode === 'libre' ? 'Resultados de la conversación' : `Resultados - Ronda ${roundResults.roundNumber}`}
            </div>
            <div className="game-private-vote-card">
              <span className="game-private-vote-kicker">Resultado privado</span>
              <strong>
                Recibiste {myRoundVotes ?? 0} {(myRoundVotes ?? 0) === 1 ? 'voto' : 'votos'}
              </strong>
              <p>Solo tú ves este dato. La tabla completa se revela al final de la partida.</p>
            </div>
            <div className="game-results-list">
              {roundResults.answers
                .slice()
                .map(a => (
                  <div key={a.id} className={`game-result-item ${a.player_id === user?.id ? 'is-me' : ''}`}>
                    <div className="game-result-header">
                      <span className="game-result-alias">{a.alias}</span>
                    </div>
                    <p className="game-result-text">{a.answer_text}</p>
                  </div>
                ))}
            </div>
            {session.mode !== 'libre' && (
              <div className="game-results-next">
                {session.current_round >= session.settings.rounds ? 'Revelación final' : 'Próxima ronda'} en{' '}
                <strong>{nextStepCountdown ?? 0}</strong>s
              </div>
            )}
          </div>
        )}

        {displayPhase === 'results' && !roundResults && (
          <div className="game-voting-placeholder">
            <div className="game-voting-icon">...</div>
            <div className="game-voting-title">Calculando resultados...</div>
          </div>
        )}

        {/* PLAYERS */}
        {displayPhase !== 'results' && !(isLibreChat && displayPhase === 'answering') && (
          <div className="game-players-panel">
            <div className="game-players-header">
              Jugadores -{' '}
              {isLibreChat && displayPhase === 'answering'
                ? <><span>{chatAliases.size}/{totalPlayers}</span><span className="game-players-sub"> conversaron</span></>
                : displayPhase === 'voting'
                ? <><span>{votedCount}/{totalPlayers}</span><span className="game-players-sub"> votaron</span></>
                : <><span>{answeredCount}/{totalPlayers}</span><span className="game-players-sub"> respondieron</span></>
              }
            </div>
            <div className="game-players-list">
              {session.players.map((p, i) => {
                const isMe = p.user_id === user?.id;
                const active = isLibreChat && displayPhase === 'answering'
                  ? chatAliases.has(p.alias)
                  : displayPhase === 'voting'
                  ? votingAliases.has(p.alias)
                  : answeredAliases.has(p.alias);
                return (
                  <div
                    key={i}
                    className={`game-player-chip ${isMe ? 'is-me' : ''} ${active ? 'answered' : ''}`}
                  >
                    <span className={`game-player-dot ${active ? 'answered' : ''}`} />
                    <span className="game-player-alias">{p.alias}</span>
                    {p.role === 'host' && <span className="game-player-badge host">HOST</span>}
                    {isMe && <span className="game-player-badge me">TÚ</span>}
                    {active && <span className="game-player-badge done">OK</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <button className="game-exit-btn" onClick={() => { audioService.playSfx('click'); navigate('/lobby'); }}>
          Salir de la partida
        </button>

      </main>
    </div>
  );
}
