// Files the build gives an address to.
declare module '*?url' { const url: string; export default url; }
declare module '*?url&no-inline' { const url: string; export default url; }
declare module '*?raw' { const text: string; export default text; }
