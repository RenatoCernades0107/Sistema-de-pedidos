# Código compartido con el sistema administrativo

Copias **idénticas** de módulos puros del sistema (raíz del repo). No se editan aquí:
si cambian, se vuelven a copiar. `sincronia.test.ts` falla si la copia se desvía
del original. En la Fase 1 se extraen a un paquete compartido (`packages/`) que
importen ambas apps.

| Copia | Original |
| --- | --- |
| `cortes/optimizador.ts` (+ su test) | `lib/cortes/optimizador.ts` |
