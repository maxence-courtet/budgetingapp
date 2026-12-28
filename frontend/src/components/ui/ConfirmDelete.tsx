interface Props {
  label?: string;
  /** What the red button says; name the thing where there is room. */
  action?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDelete({ label = "Delete this item?", action = "Delete", onConfirm, onCancel }: Props) {
  return (
    <div className="flex items-center justify-end gap-2">
      <span className="text-xs text-muted">{label}</span>
      <button
        type="button"
        onClick={onConfirm}
        className="px-3 h-9 sm:h-7 text-xs font-medium bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors"
      >
        {action}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="px-3 h-9 sm:h-7 text-xs font-medium border border-line-strong text-fg-2 rounded-xl hover:bg-surface-2 transition-colors"
      >
        Cancel
      </button>
    </div>
  );
}
