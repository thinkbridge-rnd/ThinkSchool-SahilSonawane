import { Component, ElementRef, Injector, afterNextRender, inject, output, signal } from '@angular/core';
import { ApiError } from '../../core/api-error';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../auth.service';

type LoginField = 'email' | 'password';

@Component({
  selector: 'app-login-form',
  imports: [ReactiveFormsModule],
  templateUrl: './login-form.html',
  // Shared form styles only; this form has no styles of its own.
  styleUrl: '../../shared/form.css',
})
export class LoginForm {
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly loggedIn = output<void>();

  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  private readonly submitAttempted = signal(false);

  errorFor(name: LoginField): string | null {
    const control = this.form.controls[name];
    if (!control.invalid || !(control.touched || this.submitAttempted())) {
      return null;
    }
    if (control.hasError('required')) {
      return name === 'email' ? 'Email is required.' : 'Password is required.';
    }
    return 'Enter a valid email address.';
  }

  submit(): void {
    if (this.submitting()) {
      return;
    }

    this.submitAttempted.set(true);
    this.formError.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const first = (['email', 'password'] as const).find(n => this.form.controls[n].invalid)!;
      this.focus(`#login-${first}`);
      return;
    }

    const { email, password } = this.form.getRawValue();
    this.submitting.set(true);

    this.auth.login(email.trim(), password).subscribe({
      next: () => {
        this.submitting.set(false);
        this.loggedIn.emit();
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        // 401 = wrong credentials. Anything else: the ApiError's friendly message
        // (e.g. "Can't reach the server…" for status 0).
        this.formError.set(err.status === 401 ? 'Email or password is wrong.' : err.message);
        this.form.controls.password.reset();
        this.focus('#login-password');
      },
    });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
