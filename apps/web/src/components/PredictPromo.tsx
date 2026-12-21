export function PredictPromo({ over, onOpen }: { over: number; onOpen: () => void }) {
  return (
    <div className="promo">
      <div>
        <span className="promo__eyebrow">Over {over} · Predict</span>
        <p className="promo__title">How many runs next over?</p>
        <p className="promo__note">Locks at the first ball of over {over}</p>
      </div>
      <button type="button" className="btn btn--night btn--sm" onClick={onOpen}>
        Predict
      </button>
    </div>
  );
}
