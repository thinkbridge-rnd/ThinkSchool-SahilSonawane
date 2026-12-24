import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// Same rule as the API's CreateQuoteRequestValidator: whitespace-only is
// empty, and the length is checked AFTER trimming. Validators.minLength /
// maxLength alone would accept "   " and count leading/trailing spaces.
export function trimmedLength(min: number, max: number): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const length = (control.value ?? '').trim().length;

    if (length === 0) {
      return { required: true };
    }

    if (length < min || length > max) {
      return { trimmedLength: { min, max, actual: length } };
    }

    return null;
  };
}
