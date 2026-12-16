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
      className="omnia-widget-launcher"
      data-omnia-open={isOpen ? 'true' : 'false'}
      aria-label={isOpen ? 'Fechar chat Omnia' : 'Abrir chat Omnia'}
      aria-expanded={isOpen}
      aria-controls={panelId}
      onClick={onClick}
    >
      {isOpen ? <X aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
    </button>
  );
});

export default FloatingChatButton;
