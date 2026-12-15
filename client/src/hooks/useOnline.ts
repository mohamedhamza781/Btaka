import { useEffect, useRef, useState } from "react";

/** Connection state; `onReturn` runs each time the connection comes back. */
export function useOnline(onReturn?: () => void): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  const callback = useRef(onReturn);
  callback.current = onReturn;
  useEffect(() => {
    const up = () => {
      setOnline(true);
      callback.current?.();
    };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}
