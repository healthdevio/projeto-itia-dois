import { forwardRef } from 'react';
import { MessageCircle, X } from 'lucide-react';

interface FloatingChatButtonProps {
  isOpen: boolean;
  onClick: () => void;
  panelId: string;
}

const FloatingChatButton = forwardRef<
  HTMLButtonElement,
  FloatingChatButtonProps
>(function FloatingChatButton({ isOpen, onClick, panelId }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-[calc(1rem+env(safe-area-inset-right))] z-50 size-12 items-center justify-center rounded-full border border-border/50 bg-[var(--widget-surface)] text-[var(--widget-foreground)] shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${isOpen ? 'hidden md:inline-flex' : 'inline-flex'}`}
      aria-label={isOpen ? 'Fechar chat Omnia' : 'Abrir chat Omnia'}
      aria-expanded={isOpen}
      aria-controls={panelId}
      onClick={onClick}
    >
      {isOpen ? (
        <X aria-hidden="true" className="size-5" />
      ) : (
        <MessageCircle aria-hidden="true" className="size-5" />
      )}
    </button>
  );
});

export default FloatingChatButton;
