/** The icons a vault can carry, by the name the vault stores. */
import {
  Book,
  Briefcase,
  Camera,
  Code,
  FlaskConical,
  GraduationCap,
  Heart,
  House,
  Leaf,
  Moon,
  Music,
  Star,
  type LucideIcon,
} from "lucide-react";

export const VAULT_ICONS: Record<string, LucideIcon> = {
  book: Book,
  briefcase: Briefcase,
  house: House,
  heart: Heart,
  star: Star,
  code: Code,
  flask: FlaskConical,
  "graduation-cap": GraduationCap,
  leaf: Leaf,
  moon: Moon,
  music: Music,
  camera: Camera,
};
