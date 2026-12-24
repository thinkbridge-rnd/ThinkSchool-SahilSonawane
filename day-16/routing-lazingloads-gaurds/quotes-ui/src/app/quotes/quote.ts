export interface Quote {
  id: number;
  author: string;
  text: string;
  ownerId: string;
}

// Body of POST /api/quotes. Only these two fields: ownerId comes from the token.
export interface CreateQuoteRequest {
  author: string;
  text: string;
}
