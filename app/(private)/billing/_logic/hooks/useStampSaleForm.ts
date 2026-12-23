"use client";

import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { stampInvoice, getSaleBranchId } from "../services";
import type { Invoice } from "../types/domain";

interface StampSaleFormState {
  saleId: string;
  saleLabel: string;
  customerId: string;
  paymentForm: string;
  paymentMethod: string;
  cfdiUse: string;
}

interface UseStampSaleFormResult {
  form: StampSaleFormState;
  /** Sucursal de la venta elegida; acota el buscador de receptor. null = aún desconocida. */
  saleBranchId: string | null;
  setField: <K extends keyof StampSaleFormState>(key: K, value: StampSaleFormState[K]) => void;
  selectSale: (saleId: string, saleLabel: string, customerId: string | null, saleBranchId?: string | null) => void;
  isSubmitting: boolean;
  error: Error | null;
  clearError: () => void;
  submit: () => Promise<Invoice | null>;
}

const DEFAULT: StampSaleFormState = {
  saleId: "",
  saleLabel: "",
  customerId: "",
  paymentForm: "03",
  paymentMethod: "PUE",
  cfdiUse: "G03",
};

export function useStampSaleForm(initialSaleId?: string, initialSaleLabel?: string): UseStampSaleFormResult {
  const router = useRouter();
  const [form, setForm] = useState<StampSaleFormState>({
    ...DEFAULT,
    saleId: initialSaleId ?? "",
    saleLabel: initialSaleLabel ?? "",
  });
  const [saleBranchId, setSaleBranchId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const setField = useCallback(<K extends keyof StampSaleFormState>(key: K, value: StampSaleFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  // Selecting a different sale resets the receiver override back to that sale's
  // own customer (or empty) — never carries over the previous sale's override.
  const selectSale = useCallback(
    (saleId: string, saleLabel: string, customerId: string | null, branchId: string | null = null) => {
      setForm((prev) => ({ ...prev, saleId, saleLabel, customerId: customerId ?? "" }));
      setSaleBranchId(branchId);
    },
    []
  );

  // Venta precargada por id (/billing/new?saleId=): resolver su sucursal para acotar el buscador de receptor.
  useEffect(() => {
    if (!initialSaleId) return;
    let cancelled = false;
    getSaleBranchId(initialSaleId).then((b) => { if (!cancelled) setSaleBranchId(b); });
    return () => { cancelled = true; };
  }, [initialSaleId]);

  const clearError = useCallback(() => setError(null), []);

  const submit = useCallback(async (): Promise<Invoice | null> => {
    if (!form.saleId) {
      setError(new Error("Selecciona una venta"));
      return null;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      const invoice = await stampInvoice({
        saleId: form.saleId,
        ...(form.customerId && { customerId: form.customerId }),
        ...(form.paymentForm && { paymentForm: form.paymentForm }),
        ...(form.paymentMethod && { paymentMethod: form.paymentMethod }),
        ...(form.cfdiUse && { cfdiUse: form.cfdiUse }),
      });
      router.push(`/billing/${invoice.id}`);
      return invoice;
    } catch (err) {
      setError(err as Error);
      return null;
    } finally {
      setIsSubmitting(false);
    }
  }, [form, router]);

  return { form, saleBranchId, setField, selectSale, isSubmitting, error, clearError, submit };
}
