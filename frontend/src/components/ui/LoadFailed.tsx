/** In place of a page whose data didn't load, so nothing looks empty when it isn't. */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-3 text-sm">
      <p className="text-fg">{what} didn’t load. Nothing is lost.</p>
      <button type="button" onClick={onRetry} className="h-10 px-4 rounded-lg border border-line-strong font-medium text-fg hover:border-fg">Try again</button>
    </div>
  );
}
