/* src/pages/Game.tsx */
import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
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

interface RoundResultAnswer {
  id: number;
  player_id: number;
  answer_text: string;
  alias: string;
  username: string;
  vote_count: number;
}

interface PlayerScore {
  player_id: number;
  alias: string;
  username: string;
  score: number;
}

interface RoundResult {
  roundNumber: number;
  answers: RoundResultAnswer[];
  scores: PlayerScore[];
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
};

const MAX_CHARS = 500;

export default function GamePage() {
  const { code } = useParams<{ code: string }>();
  const { token, user } = useAuth();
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
  const [submitting, setSubmitting] = useState(false);
  const [answerError, setAnswerError] = useState('');

  const [voteAnswers, setVoteAnswers] = useState<VoteAnswer[]>([]);
  const [hasVoted, setHasVoted] = useState(false);
  const [votedAnswerId, setVotedAnswerId] = useState<number | null>(null);
  const [votedCount, setVotedCount] = useState(0);
  const [votingAliases, setVotingAliases] = useState<Set<string>>(new Set());
  const [submittingVote, setSubmittingVote] = useState(false);
  const [voteError, setVoteError] = useState('');

  const [roundResults, setRoundResults] = useState<RoundResult | null>(null);
  const [finalScores, setFinalScores] = useState<PlayerScore[]>([]);
  const [returnCountdown, setReturnCountdown] = useState(15);
  const [aiReveal, setAiReveal] = useState<{ alias: string } | null>(null);
  const [revealCountdown, setRevealCountdown] = useState(5);

  const socketRef = useRef<Socket | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const returnTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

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

  useEffect(() => { loadSession(); }, [loadSession]);

  useEffect(() => {
    if (displayPhase === 'voting') loadVoteAnswers();
  }, [displayPhase, loadVoteAnswers]);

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
    if (!code) return;
    const socket = io({ path: '/socket.io' });
    socketRef.current = socket;
    socket.emit('room:join', { roomCode: code, username: user?.username });

    socket.on('game:answer_submitted', ({ answeredCount: ac, totalCount: tc, playerAlias }: {
      answeredCount: number; totalCount: number; playerAlias: string;
    }) => {
      setAnsweredCount(ac);
      setTotalPlayers(tc);
      setAnsweredAliases(prev => new Set([...prev, playerAlias]));
    });

    socket.on('game:voting_started', () => {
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

    socket.on('game:round_results', ({ roundNumber, answers, scores }: {
      roundNumber: number; answers: RoundResultAnswer[]; scores: PlayerScore[];
    }) => {
      setRoundResults({ roundNumber, answers, scores });
      setDisplayPhase('results');
    });

    socket.on('game:next_round', () => {
      setAnswerText('');
      setHasAnswered(false);
      setAnswerError('');
      setAnsweredAliases(new Set());
      setAnsweredCount(0);
      setHasVoted(false);
      setVotedAnswerId(null);
      setVoteAnswers([]);
      setVotedCount(0);
      setVotingAliases(new Set());
      setVoteError('');
      setRoundResults(null);
      loadSession();
    });

    socket.on('game:finished', ({ scores, aiReveal: reveal }: { scores: PlayerScore[], aiReveal?: { alias: string } }) => {
      setFinalScores(scores || []);
      if (reveal?.alias) {
        setAiReveal(reveal);
        setDisplayPhase('reveal');
      } else {
        setDisplayPhase('finished');
      }
    });

    socket.on('game:return_to_lobby', () => navigate(`/lobby?return=${code}`));

    return () => { socket.disconnect(); };
  }, [code, user?.username, loadSession, loadVoteAnswers, navigate]);

  useEffect(() => {
    if (displayPhase !== 'reveal') return;
    setRevealCountdown(5);
    const iv = setInterval(() => {
      setRevealCountdown(c => {
        if (c <= 1) { clearInterval(iv); setDisplayPhase('finished'); return 0; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [displayPhase]);

  async function submitAnswer() {
    if (!answerText.trim() || !code) return;
    setSubmitting(true);
    setAnswerError('');
    try {
      const data = await api(`/api/game/rooms/${code}/answers`, {
        method: 'POST',
        body: JSON.stringify({ answer_text: answerText.trim() }),
      });
      setHasAnswered(true);
      setAnsweredCount(data.answeredCount);
      setTotalPlayers(data.totalCount);
    } catch (e: unknown) {
      setAnswerError(e instanceof Error ? e.message : 'Error al enviar respuesta');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitVote(answerId: number) {
    if (!code || submittingVote) return;
    setSubmittingVote(true);
    setVoteError('');
    try {
      const data = await api(`/api/game/rooms/${code}/votes`, {
        method: 'POST',
        body: JSON.stringify({ answer_id: answerId }),
      });
      setHasVoted(true);
      setVotedAnswerId(answerId);
      setVotedCount(data.votedCount);
      setTotalPlayers(data.totalCount);
    } catch (e: unknown) {
      setVoteError(e instanceof Error ? e.message : 'Error al votar');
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
    return (
      <div className="game-shell">
        <div className="game-bg" />
        <nav className="game-nav">
          <div className="game-nav-left"><span className="game-logo">THE TURING ARENA</span></div>
        </nav>
        <main className="game-main">
          <div className="game-reveal-card">
            <div className="game-reveal-kicker">REVELACIÓN</div>
            <div className="game-reveal-headline">¡ERA UNA IA!</div>
            <div className="game-reveal-alias">{aiReveal.alias}</div>
            <div className="game-reveal-desc">Este jugador era el bot entre ustedes</div>
            <div className="game-reveal-timer">Ranking en {revealCountdown}s...</div>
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
        <main className="game-main">
          <div className="game-finished-card">
            <div className="game-finished-title">Ranking Final</div>
            <div className="game-ranking">
              {finalScores.map((s, i) => (
                <div
                  key={s.player_id}
                  className={`game-rank-row rank-${i + 1} ${s.player_id === user?.id ? 'is-me' : ''}`}
                >
                  <span className="game-rank-pos">#{i + 1}</span>
                  <span className="game-rank-alias">{s.alias}</span>
                  <span className="game-rank-score">{s.score} pts</span>
                </div>
              ))}
              {finalScores.length === 0 && (
                <p className="game-empty-msg">Sin puntajes registrados</p>
              )}
            </div>
          </div>
          <div className="game-return-row">
            <button
              className="game-return-btn"
              onClick={() => { clearInterval(returnTimerRef.current!); navigate(`/lobby?return=${code}`); }}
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

  const timerPct = session.duration_seconds > 0 ? (timeLeft / session.duration_seconds) * 100 : 0;
  const timerDanger = timeLeft <= 10 && timeLeft > 0;
  const timerOut = timeLeft === 0;
  const charsLeft = MAX_CHARS - answerText.length;
  const showTimer = displayPhase === 'answering' || displayPhase === 'voting';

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
            Ronda {session.current_round} / {session.settings.rounds}
          </span>
          <span className="game-user-pill">
            {user?.username}
          </span>
        </div>
      </nav>

      <main className="game-main">

        <div className="game-phase-row">
          <div className="game-phase-badge">
            {PHASE_LABEL[displayPhase] ?? displayPhase}
          </div>
          <div className="game-room-pill">SALA: {code}</div>
        </div>

        {showTimer && (
          <div className={`game-timer ${timerDanger ? 'danger' : ''} ${timerOut ? 'out' : ''}`}>
            <div className="game-timer-number">
              {timerOut ? 'TIEMPO' : timeLeft}
            </div>
            <div className="game-timer-track">
              <div className="game-timer-fill" style={{ width: `${timerPct}%` }} />
            </div>
          </div>
        )}

        {session.prompt && displayPhase !== 'results' && (
          <div className="game-prompt-card">
            <div className="game-prompt-type">Pregunta de la ronda</div>
            <p className="game-prompt-content">{session.prompt.content}</p>
          </div>
        )}

        {/* ANSWERING */}
        {displayPhase === 'answering' && (
          <div className="game-answer-area">
            {hasAnswered ? (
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
                  onChange={e => { setAnswerText(e.target.value.substring(0, MAX_CHARS)); setAnswerError(''); }}
                  disabled={submitting || timerOut}
                  rows={4}
                />
                <div className="game-answer-footer">
                  <span className={`game-char-count ${charsLeft < 50 ? 'warn' : ''}`}>
                    {charsLeft} caracteres restantes
                  </span>
                  {answerError && <span className="game-answer-error">{answerError}</span>}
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
          </div>
        )}

        {/* VOTING */}
        {displayPhase === 'voting' && (
          <div className="game-vote-area">
            <div className="game-answer-label">
              {hasVoted ? 'Tu voto fue registrado' : 'Vota por la mejor respuesta'}
            </div>
            {voteError && <div className="game-vote-error">{voteError}</div>}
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
                      {submittingVote ? '...' : 'Votar por esta'}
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
          <div className="game-results-area">
            <div className="game-results-title">
              Resultados - Ronda {roundResults.roundNumber}
            </div>
            <div className="game-results-list">
              {roundResults.answers
                .slice()
                .sort((a, b) => b.vote_count - a.vote_count)
                .map(a => (
                  <div key={a.id} className={`game-result-item ${a.player_id === user?.id ? 'is-me' : ''}`}>
                    <div className="game-result-header">
                      <span className="game-result-alias">{a.alias}</span>
                      <span className={`game-result-votes ${a.vote_count > 0 ? 'has-votes' : ''}`}>
                        {a.vote_count} {a.vote_count === 1 ? 'voto' : 'votos'}
                      </span>
                    </div>
                    <p className="game-result-text">{a.answer_text}</p>
                  </div>
                ))}
            </div>
            <div className="game-scores-panel">
              <div className="game-scores-title">Puntuación acumulada</div>
              {roundResults.scores.map((s, i) => (
                <div key={s.player_id} className={`game-score-row ${s.player_id === user?.id ? 'is-me' : ''}`}>
                  <span className="game-score-rank">#{i + 1}</span>
                  <span className="game-score-alias">{s.alias}</span>
                  <span className="game-score-pts">{s.score} pts</span>
                </div>
              ))}
            </div>
            <div className="game-results-next">Próxima ronda en breve...</div>
          </div>
        )}

        {displayPhase === 'results' && !roundResults && (
          <div className="game-voting-placeholder">
            <div className="game-voting-icon">...</div>
            <div className="game-voting-title">Calculando resultados...</div>
          </div>
        )}

        {/* PLAYERS */}
        {displayPhase !== 'results' && (
          <div className="game-players-panel">
            <div className="game-players-header">
              Jugadores -{' '}
              {displayPhase === 'voting'
                ? <><span>{votedCount}/{totalPlayers}</span><span className="game-players-sub"> votaron</span></>
                : <><span>{answeredCount}/{totalPlayers}</span><span className="game-players-sub"> respondieron</span></>
              }
            </div>
            <div className="game-players-list">
              {session.players.map((p, i) => {
                const isMe = p.user_id === user?.id;
                const active = displayPhase === 'voting'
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

        <button className="game-exit-btn" onClick={() => navigate('/lobby')}>
          Salir de la partida
        </button>

      </main>
    </div>
  );
}
