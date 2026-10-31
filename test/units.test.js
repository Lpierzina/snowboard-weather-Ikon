import test from 'node:test';
import assert from 'node:assert/strict';
import {
  celsiusToFahrenheit, fahrenheitToCelsius, kmhToMph, mphToKmh,
  cmToInches, inchesToCm, metersToFeet, feetToMeters, kmToMiles, milesToKm
} from '../units.js';

const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected}`);

test('canonical unit conversions match required formulas', () => {
  close(celsiusToFahrenheit(0), 32);
  close(kmhToMph(100), 62.1371);
  close(cmToInches(2.54), 1);
  close(metersToFeet(100), 328.084);
  close(kmToMiles(10), 6.21371);
});

test('round trips retain canonical precision', () => {
  close(fahrenheitToCelsius(celsiusToFahrenheit(-13.27)), -13.27);
  close(mphToKmh(kmhToMph(76.42)), 76.42);
  close(inchesToCm(cmToInches(47.31)), 47.31);
  close(feetToMeters(metersToFeet(3142.7)), 3142.7);
  close(milesToKm(kmToMiles(18.9)), 18.9);
});
