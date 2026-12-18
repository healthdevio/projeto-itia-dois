import { useEffect, useRef, useState, type ComponentProps } from 'react';
import ExpandedChat from './ExpandedChat';
import FloatingChatButton from './FloatingChatButton';
import MiniChat from './MiniChat';

export function PanelPreview(args: ComponentProps<typeof MiniChat>) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(args.isExpanded);
  const Panel = expanded ? ExpandedChat : MiniChat;
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else launcherRef.current?.focus();
  }, [open, expanded]);

  function close() {
    args.onClose();
    setOpen(false);
  }
  return (
    <>
      <div id={args.panelId}>
        {open && (
          <Panel
            {...args}
            inputRef={inputRef}
            isExpanded={expanded}
            onToggleExpanded={() => {
              args.onToggleExpanded();
              setExpanded(!expanded);
            }}
            onClose={close}
          />
        )}
      </div>
      <FloatingChatButton
        ref={launcherRef}
        isOpen={open}
        onClick={open ? close : () => setOpen(true)}
        panelId={args.panelId}
      />
    </>
  );
}
