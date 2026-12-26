/** Mellékhatásos import a szerver belépési pontjához (index.ts). Kizárólag ott használd: a szkriptek és a tesztek nem függhetnek tőle. */
import { assertSafeDevDatabase } from "./dev-database-guard";

assertSafeDevDatabase(process.env);
