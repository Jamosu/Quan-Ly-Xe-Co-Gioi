import compression = require('compression');

// Keep realtime events and already-compressed downloads outside the JSON compressor.
export const jsonCompression = compression({
  threshold: 2048,
  level: 3,
  filter: (request, response) => /^application\/json\b/i.test(String(response.getHeader('Content-Type') || '')) && compression.filter(request, response),
});
