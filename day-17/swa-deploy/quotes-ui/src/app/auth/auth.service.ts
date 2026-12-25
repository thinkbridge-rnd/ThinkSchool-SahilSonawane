import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map } from 'rxjs';

// Shape of 200 from POST /api/auth/login (snake_case, see LoginResponse.cs).
interface LoginResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  // Memory only: a page refresh logs the user out. No refresh-token flow.
  private readonly accessToken = signal<string | null>(null);

  readonly token = this.accessToken.asReadonly();
  readonly isLoggedIn = computed(() => this.accessToken() !== null);

  login(email: string, password: string): Observable<void> {
    return this.http
      .post<LoginResponse>('/api/auth/login', { email, password })
      .pipe(map(response => this.accessToken.set(response.access_token)));
  }

  logout(): void {
    this.accessToken.set(null);
  }
}
