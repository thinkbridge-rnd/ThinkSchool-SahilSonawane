import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { CreateQuoteRequest, Quote } from './quote';

@Injectable({ providedIn: 'root' })
export class QuotesService {
  private readonly http = inject(HttpClient);

  getQuotes(page: number, size: number): Observable<Quote[]> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<Quote[]>('/api/quotes', { params });
  }

  getQuote(id: number): Observable<Quote> {
    return this.http.get<Quote>(`/api/quotes/${id}`);
  }

  // 200 (not 201) with the saved quote. Needs a Bearer token (auth.interceptor.ts).
  createQuote(body: CreateQuoteRequest): Observable<Quote> {
    return this.http.post<Quote>('/api/quotes', body);
  }

  // delete one.register delete service to make http call
  deleteQuote(id:number): Observable<void> {
    return this.http.delete<void>(`/api/quotes/${id}`);
  }
}
