# Payment Link API

Express server that creates Stripe products, prices, and payment links via HTTP.

## Prerequisites
- Node 18+
- Stripe secret key with Payment Links enabled

## Setup
```sh
npm install
STRIPE_SECRET_KEY=sk_test_... PORT=3000 npm start
```

## Endpoints
- `GET /health` → simple health check
- `POST /payment-links` → create (or reuse) a product/price and return a payment link

### Create a payment link
```sh
curl -X POST http://localhost:3000/payment-links \
	-H "Content-Type: application/json" \
	-d '{
		"name": "Demo",
		"description": "Example item",
		"amount": 5000,
		"currency": "usd",
		"quantity": 1
	}'
```

Body fields:
- `name` / `description`: Optional. Defaults to a sample product when omitted.
- `amount`: Optional when `priceId` is provided; otherwise required. Smallest currency unit (e.g., cents/paise).
- `currency`: ISO code (e.g., `usd`). Defaults to `usd`.
- `quantity`: Optional, defaults to `1`.
- `productId`: Optional. Reuse an existing product instead of creating one.
- `priceId`: Optional. Reuse an existing price; when provided, `amount`, `currency`, and `productId` are ignored.

Sample response:
```json
{
	"productId": "prod_123",
	"priceId": "price_123",
	"paymentLink": "https://pay.stripe.com/...",
	"reused": { "product": false, "price": false }
}
```

## Subscription helper
Create a starter subscription price (requires `STRIPE_SECRET_KEY`):
```sh
npm run subscription
```
