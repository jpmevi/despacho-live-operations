import { pick } from "./random.ts";

/** Invented first names and initials. No real person is behind them. */
const FIRST = ["Marvin", "Lesbia", "Josué", "Wendy", "Byron", "Ingrid", "Selvin", "Karla", "Estuardo", "Mirna", "Edgar", "Glenda", "Rony", "Sheny", "Otto", "Vilma", "Hugo", "Dulce", "Erick", "Nery", "Alba", "Luis", "Yesenia", "Mynor", "Aura", "Danilo", "Brenda", "Kevin", "Olga", "Jairo", "Rubí", "César", "Heidy", "Walter", "Telma", "Julio", "Sonia", "Elmer", "Lucía", "Fredy"];
const LAST = "ABCDEFGHJLMNOPRSTVXYZ";
const CLIENT = ["Ana", "Diego", "Sofía", "Mateo", "Camila", "Andrés", "Valeria", "Pablo", "Renata", "Tomás", "Elena", "Bruno", "Paola", "Iván", "Marta", "Gabriel"];

export const courierName = (seed: number, id: number) => `${FIRST[(id * 7 + (seed % 40)) % FIRST.length]} ${LAST[pick(seed, 40, id, LAST.length)]}.`;
export const clientName = (seed: number, order: number) => `${CLIENT[pick(seed, 41, order, CLIENT.length)]} ${LAST[pick(seed, 42, order, LAST.length)]}.`;
/** 0000 is not a valid Guatemalan prefix, so these can never reach anyone. */
export const phone = (seed: number, order: number) => `0000-${String(1000 + pick(seed, 43, order, 9000))}`;
export const unit = (id: number) => `R-${String(id + 1).padStart(2, "0")}`;
export const orderCode = (id: number) => `P-${1001 + id}`;
