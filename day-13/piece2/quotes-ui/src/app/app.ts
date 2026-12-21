import { Component, signal } from '@angular/core';
import { QuoteDetail } from './quote-detail';
import { QuoteList } from './quote-list';

@Component({
  selector: 'app-root',
  imports: [QuoteList, QuoteDetail],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  readonly selectedId = signal<number | null>(null);
}
