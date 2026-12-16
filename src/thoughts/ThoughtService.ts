import { QUOTES, type Quote } from './quotes.js';

/**
 * Hands out quotes from a shuffled deck, so nothing repeats until every quote has been shown.
 * When the deck is reshuffled the previous quote is never drawn first again.
 */
export class ThoughtService {
  private deck: Quote[] = [];
  private deckSource: readonly Quote[] | null = null;
  private last: Quote | null = null;
  private readonly getQuotes: () => readonly Quote[];

  /** `source` is a fixed list, or a function that returns the current list (used to reload a file). */
  constructor(
    source: readonly Quote[] | (() => readonly Quote[]) = QUOTES,
    private readonly random: () => number = Math.random,
  ) {
    this.getQuotes = typeof source === 'function' ? source : () => source;
    if (this.getQuotes().length === 0) throw new Error('ThoughtService needs at least one quote');
  }

  next(): Quote {
    const quotes = this.getQuotes();
    // Start a new deck when it is used up or when the list itself changed (the file was edited).
    if (this.deck.length === 0 || quotes !== this.deckSource) this.refill(quotes);
    const quote = this.deck.pop() as Quote;
    this.last = quote;
    return quote;
  }

  private refill(quotes: readonly Quote[]): void {
    this.deckSource = quotes;
    const deck = [...quotes];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j] as Quote, deck[i] as Quote];
    }
    // The deck is drawn from the end; make sure the first draw differs from the last quote shown.
    if (this.last && deck.length > 1 && deck[deck.length - 1] === this.last) {
      const swap = deck.length - 2;
      [deck[deck.length - 1], deck[swap]] = [deck[swap] as Quote, deck[deck.length - 1] as Quote];
    }
    this.deck = deck;
  }
}
