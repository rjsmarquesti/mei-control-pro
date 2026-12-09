-- Recorrência: "só daqui pra frente" ao voltar ao plano Pro ou retomar de uma pausa.
-- Aditiva e opcional: linhas existentes ficam com NULL (comportamento anterior).
ALTER TABLE "recurrences" ADD COLUMN "skipped_through" DATE;
