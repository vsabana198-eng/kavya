/// <reference types="vite/client" />

// Plain-JS modules (components, api client, voice) are imported from TSX without type declarations.
declare module '@/components/*';
declare module '@/voice/*';
declare module '@/api/client';
declare module '@/i18n';
