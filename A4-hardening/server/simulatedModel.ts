import { setTimeout as delay } from 'node:timers/promises';

const WORDS = 'Evidence reviewed frame by frame shows a consistent recoil pattern across every verified handcam clip. '.split(' ');

// Stands in for an LLM: about 1500 tokens, far faster than a screen can refresh.
// Swap it for any AsyncIterable<string> from a real model SDK.
export async function* simulatedModel(tokens = 1500): AsyncGenerator<string> {
  for (let i = 0; i < tokens; i++) {
    yield `${WORDS[i % WORDS.length]} `;
    if (i % 10 === 9) await delay(5);
  }
}
