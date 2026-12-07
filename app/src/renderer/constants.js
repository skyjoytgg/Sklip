// Listes partagées entre l'accueil, les réglages et l'assistant de départ.
export const THEMES = [
  { id: 'kills', label: 'Kills / Aces / Clutchs' },
  { id: 'reactions', label: 'Réactions des mates' },
  { id: 'drole', label: 'Moments drôles' },
  { id: 'communaute', label: 'Moments communauté' },
  { id: 'discussion', label: 'Discussion (Just Chatting)' },
  { id: 'bestof', label: 'Best-of du live' },
  { id: 'tous', label: 'Tous les clips du live' },
  { id: 'youtube', label: 'Vidéo YouTube (8–15 min)' },
  { id: 'youtube_partie', label: 'Vidéo YouTube : une partie' },
];
// Thèmes qui ne se choisissent pas dans les réglages (seulement leur nom dans l'éditeur).
export const OTHER_THEMES = [
  { id: 'compil', label: 'Mes clips' },     // montage fait avec des clips déposés (Medal ou autres)
];

export const MODES = {
  end_of_stream: 'Auto à la fin du stream',
  live: 'Pendant le stream (PC puissant)',
  manual: 'Manuel',
};

export const DURATIONS = [30, 60, 120, 180, 300];      // secondes ; 180 (3 min) par défaut
export const durationLabel = (s) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s / 60} min`);

export const FORMATS = [['9x16', '9:16 (TikTok, Shorts, Reels)'], ['16x9', '16:9 (YouTube)']];
