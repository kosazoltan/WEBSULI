/** Standard GPT-6.3 Astra, USD per request. https://developers.openai.com/api/docs/models/gpt-6.3-astra
 * The Responses API includes cache reads and writes in input_tokens. Apply the long-context rate per request. */
export function astraCostUsd(input: number, cached: number, output: number, cacheWrite = 0, cacheWrite12h = 0): number {
  const long = input > 272_000;
  const read = Math.min(input, Math.max(0, cached));
  const writes = Math.min(input - read, Math.max(0, cacheWrite));
  const extended = Math.min(writes, Math.max(0, cacheWrite12h));
  return ((input - read - writes) * (long ? 16 : 8) + read * (long ? 0.8 : 0.4)
    + (writes - extended) * (long ? 20 : 10) + extended * (long ? 40 : 20)
    + output * (long ? 60 : 40)) / 1_000_000;
}
