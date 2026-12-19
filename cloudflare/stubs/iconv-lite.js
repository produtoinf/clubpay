// iconv-lite simplificado para o Workers: só UTF-8.
function getDecoder() {
  const d = new TextDecoder('utf-8');
  return { write: (b) => d.decode(b, { stream: true }), end: () => d.decode() };
}
module.exports = {
  decode(buf) { return new TextDecoder('utf-8').decode(buf); },
  encodingExists(enc) { return /^(utf-?8|us-ascii|ascii)$/i.test(enc || ''); },
  getDecoder,
};
