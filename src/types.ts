export type GameMode = 'detective' | 'juicio';
export type Phase = 'setup' | 'preparacion' | 'conversacion' | 'preguntas' | 'votacion' | 'revelacion';
export type SenderType = 'master' | 'human' | 'ai' | 'system';

export interface Topic {
  tema: string;
  descripcion: string;
  categoria: string;
}

export interface Profile {
  nombre_ficticio: string;
  edad: number;
  ciudad: string;
  ocupacion: string;
  hobbies: string[];
  dato_personal: string;
  opinion_sobre_tema: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  type: SenderType;
  content: string;
  createdAt: string;
}

export interface GameState {
  mode: GameMode;
  phase: Phase;
  topic: Topic;
  profile: Profile;
  messages: ChatMessage[];
  votes: Record<string, string>;
  apiKey: string;
}
