export interface User {
  id: string;
  name: string;
  isTalking: boolean;
  color: string;
}

export type Message = 
  | { type: 'init'; userId: string; users: User[] }
  | { type: 'user_joined'; user: User }
  | { type: 'user_left'; userId: string }
  | { type: 'talk_start'; userId: string }
  | { type: 'talk_stop'; userId: string }
  | { type: 'audio_chunk'; userId: string; data: string }; // base64 audio
