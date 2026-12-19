// What the owner said in the current Live turn, for tools that must judge a step against the request (empty-space clicks, the profile hint).
let words = '';
export const setTurnWords = (w) => { words = String(w ?? ''); };
export const getTurnWords = () => words;
