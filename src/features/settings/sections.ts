/** The sections of the settings sheet, in the order its left side lists them. */
import { ArrowRightLeft, History, Info, Keyboard, ShieldCheck, Sparkles, Type, Vault, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { AboutSection } from "./about/AboutSection";
import { AssistantSection } from "./assistant/AssistantSection";
import { BackupsSection } from "./backups/BackupsSection";
import { EditorSection } from "./editor/EditorSection";
import { ExchangeSection } from "./exchange/ExchangeSection";
import { PrivacySection } from "./privacy/PrivacySection";
import { ShortcutsSection } from "./shortcuts/ShortcutsSection";
import { VaultSection } from "./vault/VaultSection";

export type SectionId = "editor" | "privacy" | "vault" | "backups" | "exchange" | "shortcuts" | "assistant" | "about";

export interface Section {
  id: SectionId;
  title: string;
  /** One line under the title. */
  lead: string;
  icon: LucideIcon;
  Component: ComponentType;
  /** Listed only while a vault is open. */
  needsVault?: boolean;
}

export const SECTIONS: Section[] = [
  { id: "editor", title: "Editor", lead: "How the text of a note looks while you write.", icon: Type, Component: EditorSection },
  { id: "privacy", title: "Lock and privacy", lead: "When a vault closes by itself, and what the window shows to others.", icon: ShieldCheck, Component: PrivacySection },
  { id: "vault", title: "This vault", lead: "Its name and color, its password, and where it lives.", icon: Vault, Component: VaultSection, needsVault: true },
  { id: "backups", title: "Backups", lead: "Copies of your vaults, kept on this computer.", icon: History, Component: BackupsSection },
  { id: "exchange", title: "Import and export", lead: "Bring notes in from another app, or take them out.", icon: ArrowRightLeft, Component: ExchangeSection },
  { id: "shortcuts", title: "Shortcuts", lead: "Click a shortcut to record a new one.", icon: Keyboard, Component: ShortcutsSection },
  { id: "assistant", title: "Assistant", lead: "A model that runs on this computer.", icon: Sparkles, Component: AssistantSection },
  { id: "about", title: "About", lead: "What WNotes is, and where your notes are.", icon: Info, Component: AboutSection },
];
