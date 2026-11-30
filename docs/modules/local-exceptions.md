# Local exception lowering

`planLocalExceptions` identifies synchronous try/catch regions with no binding or finally and a closed body of primitive operations, branches, declarations, returns and literal throws. Calls, member access, nested loops and non-local control transfers are excluded. `lowerLocalCatch` replaces the direct throws with a flag and exit from a single-iteration loop. The catch block runs only on that path. Returns leave the function directly. Other exception constructs retain BQ2201 until their semantics are implemented.
