export interface FrameBatcher {
  push: (text: string) => void;
  flush: () => void;
  cancel: () => void;
}

// Collects tokens and hands them over at most once per animation frame, so React renders
// at the refresh rate however fast the model writes
export function createFrameBatcher(commit: (text: string) => void): FrameBatcher {
  let buffer = '';
  let frame: number | null = null;

  const flush = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (!buffer) return;
    const text = buffer;
    buffer = '';
    commit(text);
  };

  return {
    push(text) {
      buffer += text;
      frame ??= requestAnimationFrame(flush);
    },
    flush,
    cancel() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      buffer = '';
    },
  };
}
