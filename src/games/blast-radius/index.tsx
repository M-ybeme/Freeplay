import type { GameDefinition } from "../../types/game";
import { BlastRadius } from "./BlastRadius";

export const definition: GameDefinition = {
  id: "blast-radius",
  name: "Blast Radius",
  description: "Turn-based artillery on a battlefield you blow apart. (In development: battlefield sandbox.)",
  category: "arcade",
  size: "wide",
  orientation: "any",
  maxPlayers: 2,
  supportsTouch: true,
  supportsKeyboard: true,
};

export default BlastRadius;
