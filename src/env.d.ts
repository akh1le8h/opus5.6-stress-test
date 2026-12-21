/// <reference types="vite/client" />
declare module 'virtual:generator-hash' {
  const hashes: { height: string; rocks: string; trees: string; plants: string; arch: string };
  export default hashes;
}
