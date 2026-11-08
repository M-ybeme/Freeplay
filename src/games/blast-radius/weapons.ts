/*
 * What a weapon is: numbers the shot simulation reads. Phase 3 has only
 * the standard shell. Later weapons add their own numbers and, where they
 * behave differently (splitting, tunnelling, bouncing, adding ground),
 * hooks into the simulation; nothing here assumes every weapon is a
 * single shell that makes a round hole.
 */

export interface Weapon {
  id: string;
  name: string;
  /** Launch speed at full power, cells/s. */
  maxSpeed: number;
  /** How strongly wind pushes it (1 = normal). */
  windScale: number;
  /** Radius of ground removed. */
  crater: number;
  /** Damage falls off to zero at this distance from the blast. */
  blastRadius: number;
  /** Damage at the centre of the blast. */
  damage: number;
  /** Damage to a tank the shell strikes directly (instead of the blast falloff). */
  directDamage: number;
}

export const STANDARD_SHELL: Weapon = {
  id: "standard",
  name: "Standard Shell",
  maxSpeed: 650,
  windScale: 1,
  crater: 30,
  blastRadius: 44,
  damage: 45,
  directDamage: 60,
};
