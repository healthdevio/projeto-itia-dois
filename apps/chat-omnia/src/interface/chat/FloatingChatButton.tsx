import { MessageCircle, X } from 'lucide-react';

interface FloatingChatButtonProps {
  isOpen: boolean;
  onClick: () => void;
}

function FloatingChatButton({ isOpen, onClick }: FloatingChatButtonProps) {
  return (
    <button
      className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-[calc(1rem+env(safe-area-inset-right))] z-50 size-12 rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 ${isOpen ? 'hidden md:inline-flex' : 'inline-flex'}`}
      aria-label={isOpen ? 'Fechar chat' : 'Abrir chat'}
      onClick={onClick}
    >
      {isOpen === true ? <X /> : <MessageCircle />}
    </button>
  );
}

export default FloatingChatButton;
