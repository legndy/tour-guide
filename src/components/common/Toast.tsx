export interface ToastProps {
  message: string | null;
}

export function Toast({ message }: ToastProps) {
  if (!message) return null;
  return (
    <div className="tg-toast" role="status" aria-live="polite" data-testid="toast-banner">
      {message}
    </div>
  );
}
