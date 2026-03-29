/**
 * Base contract for every domain event in the games service.
 *
 * All fields are readonly — events are immutable facts about what happened.
 */
export interface DomainEvent {
  /** Unique identifier for this specific event occurrence (UUID). */
  readonly eventId: string;

  /** ISO-8601 timestamp of when the event was raised inside the domain. */
  readonly occurredAt: Date;

  /** Discriminator string — always the concrete class name in PascalCase. */
  readonly eventType: string;
}
