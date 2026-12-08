import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Toast from '@radix-ui/react-toast';
const FeedbackContext = createContext<(message: string) => void>(() => {});
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ id: number; message: string } | null>(null);
  const [open, setOpen] = useState(false);
  const toastRef = useRef<HTMLLIElement>(null);
  const notify = useCallback((message: string) => { setNotice(current => ({ id: (current?.id ?? 0) + 1, message })); setOpen(true); }, []);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!toastRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [open]);
  return <FeedbackContext.Provider value={notify}><Toast.Provider duration={6000} swipeDirection="right">{children}{notice && <Toast.Root ref={toastRef} key={notice.id} className="feedback-toast" open={open} onOpenChange={setOpen} type="background"><Toast.Description>{notice.message}</Toast.Description></Toast.Root>}<Toast.Viewport className="toast-viewport" label="通知（按 F8 聚焦）"/></Toast.Provider></FeedbackContext.Provider>;
}
export function useFeedback() { return useContext(FeedbackContext); }
