/**
 * A short line above Bozo, so a quick answer needs no chat window (§5.3).
 *
 * Drawn with stepped box-shadows rather than border-radius: a pixel-art bubble
 * must have hard corners at every scale, and a blurred shadow would betray the
 * aesthetic the moment the window went transparent.
 */

interface Props {
  text: string | null;
  /** Flip the tail when Bozo is near the right edge of the screen. */
  side?: 'left' | 'right';
}

export function SpeechBubble({ text, side = 'left' }: Props) {
  if (!text) return null;
  return (
    <div className={`bubble bubble--${side}`} role="status" aria-live="polite">
      <span className="bubble__text">{text}</span>
      <span className="bubble__tail" aria-hidden="true" />
    </div>
  );
}
