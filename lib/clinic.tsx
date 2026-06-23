/**
 * lib/clinic.tsx
 *
 * The clinic-context provider. A doctor with multiple clinics picks an "active
 * clinic" (or "All clinics"); the Patients list filters to it and new sessions
 * are tagged with it. The selection is persisted per-device so it survives
 * restarts.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listClinics, type Clinic } from './api/doctor';
import { useAuth } from './auth';

const STORE_KEY = 'sensera.doctor.activeClinic';

type ClinicContextValue = {
  clinics: Clinic[];
  loading: boolean;
  /** null = "All clinics". */
  activeClinicId: string | null;
  activeClinic: Clinic | null;
  /** Best clinic to attribute a new session to when in "All" mode. */
  defaultClinic: Clinic | null;
  setActiveClinicId: (id: string | null) => void;
  refresh: () => Promise<void>;
};

const ClinicContext = createContext<ClinicContextValue | null>(null);

export function ClinicProvider({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeClinicId, setActiveId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setClinics(await listClinics());
    } catch {
      // keep prior list on transient failure
    } finally {
      setLoading(false);
    }
  }, []);

  // Restore the persisted selection once.
  useEffect(() => {
    AsyncStorage.getItem(STORE_KEY)
      .then((v) => {
        if (v) setActiveId(v);
      })
      .catch(() => {});
  }, []);

  // Load clinics when signed in + onboarded; clear on sign-out.
  useEffect(() => {
    if (user && profile) {
      setLoading(true);
      void refresh();
    } else {
      setClinics([]);
      setLoading(false);
    }
  }, [user?.id, !!profile, refresh]);

  const setActiveClinicId = useCallback((id: string | null) => {
    setActiveId(id);
    if (id) AsyncStorage.setItem(STORE_KEY, id).catch(() => {});
    else AsyncStorage.removeItem(STORE_KEY).catch(() => {});
  }, []);

  // If a persisted clinic was deleted, fall back to "All".
  useEffect(() => {
    if (activeClinicId && clinics.length && !clinics.some((c) => c.id === activeClinicId)) {
      setActiveClinicId(null);
    }
  }, [clinics, activeClinicId, setActiveClinicId]);

  const activeClinic = clinics.find((c) => c.id === activeClinicId) ?? null;
  const defaultClinic = clinics.find((c) => c.isDefault) ?? clinics[0] ?? null;

  return (
    <ClinicContext.Provider
      value={{
        clinics,
        loading,
        activeClinicId,
        activeClinic,
        defaultClinic,
        setActiveClinicId,
        refresh,
      }}
    >
      {children}
    </ClinicContext.Provider>
  );
}

export function useClinic(): ClinicContextValue {
  const ctx = useContext(ClinicContext);
  if (!ctx) throw new Error('useClinic must be used inside <ClinicProvider>');
  return ctx;
}
