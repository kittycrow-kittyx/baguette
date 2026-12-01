# Arithmetic fixture

`add(left, right)` returns the sum of two numbers. It is a standalone entry point used to exercise source lowering, ABI export and WebAssembly generation without a consumer project.

`localCatch` covers the exceptional path, an early return and normal completion through a numeric ABI.

`localCaughtValue` verifies that a bound catch receives the original numeric value from a closed synchronous throw. Negative input throws 17 and returns 20 after catch handling; non-negative input returns its value plus one.
