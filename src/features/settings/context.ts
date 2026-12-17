import { createContext, useContext } from "react";

/** What a section may ask of the sheet it is shown in. */
export interface SettingsContextValue {
  /** Closes the sheet: after "go see them", or when the vault it was about has closed. */
  close(): void;
}

export const SettingsContext = createContext<SettingsContextValue>({ close() {} });

export const useSettings = () => useContext(SettingsContext);
