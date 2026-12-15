import { useRef, useState, type ReactNode } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from "@mui/material";

/**
 * Asks Operations for the delivery time in minutes. `ask` resolves to the
 * number, or null when they cancel.
 */
export function useEtaPrompt(): { ask: () => Promise<number | null>; dialog: ReactNode } {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("45");
  const resolver = useRef<(minutes: number | null) => void>(() => {});
  const minutes = Number(value);
  const valid = Number.isInteger(minutes) && minutes >= 5 && minutes <= 720;

  const close = (result: number | null) => {
    setOpen(false);
    resolver.current(result);
  };

  return {
    ask: () =>
      new Promise((resolve) => {
        resolver.current = resolve;
        setOpen(true);
      }),
    dialog: (
      <Dialog open={open} onClose={() => close(null)} fullWidth maxWidth="xs">
        <DialogTitle fontWeight={800}>وقت التوصيل المتوقع</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            type="number"
            label="بالدقائق (من 5 إلى 720)"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            helperText="يظهر هذا الوقت للزبون والمتجر ويبدأ العدّ التنازلي الآن."
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => close(null)}>إلغاء</Button>
          <Button variant="contained" disabled={!valid} onClick={() => close(minutes)}>
            تأكيد
          </Button>
        </DialogActions>
      </Dialog>
    ),
  };
}
