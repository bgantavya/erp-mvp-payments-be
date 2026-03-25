import Stripe from "stripe"
import express from "express"

const app = express()
app.use(express.json())

class BadRequestError extends Error {}

const requireKey = () => {
    const key = process.env.STRIPE_SECRET_KEY
    if (!key) {
        throw new Error("Missing STRIPE_SECRET_KEY environment variable.")
    }
    return key
}

const stripe = new Stripe(requireKey())

const DEFAULT_PRODUCT = {
    name: "Sample Product",
    description: "Demo item for payment link MVP",
    amount: 5000,
    currency: "usd",
}

const parsePositiveInt = (value, field) => {
    const parsed = Number.parseInt(value, 10)
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new BadRequestError(`${field} must be a positive integer.`)
    }
    return parsed
}

const ensureProduct = async ({ productId, name, description }) => {
    if (productId) {
        return { id: productId, reused: true }
    }
    const product = await stripe.products.create({ name, description })
    return { ...product, reused: false }
}

const ensurePrice = async ({ priceId, productId, currency, amount }) => {
    if (priceId) {
        return { id: priceId, reused: true }
    }
    const price = await stripe.prices.create({
        product: productId,
        currency,
        unit_amount: amount,
    })
    return { ...price, reused: false }
}

const createPayLink = async ({ priceId, quantity }) => {
    const link = await stripe.paymentLinks.create({
        line_items: [
            {
                price: priceId,
                quantity,
            },
        ],
    })
    return link
}

const validateRequest = (body) => {
    const quantity = parsePositiveInt(body.quantity ?? 1, "quantity")

    if (!body.priceId) {
        const amount = parsePositiveInt(body.amount ?? DEFAULT_PRODUCT.amount, "amount")
        const currency = (body.currency || DEFAULT_PRODUCT.currency).toLowerCase()

        return {
            productId: body.productId,
            priceId: undefined,
            name: body.name || DEFAULT_PRODUCT.name,
            description: body.description || DEFAULT_PRODUCT.description,
            amount,
            currency,
            quantity,
        }
    }

    return {
        productId: body.productId,
        priceId: body.priceId,
        name: body.name,
        description: body.description,
        amount: undefined,
        currency: undefined,
        quantity,
    }
}

app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
})

app.post("/payment-links", async (req, res) => {
    try {
        const input = validateRequest(req.body || {})

        let product
        if (!input.priceId) {
            product = await ensureProduct({
                productId: input.productId,
                name: input.name,
                description: input.description,
            })
        }

        const price = input.priceId
            ? { id: input.priceId, reused: true }
            : await ensurePrice({
                    priceId: undefined,
                    productId: (product || {}).id,
                    currency: input.currency,
                    amount: input.amount,
                })

        const link = await createPayLink({ priceId: price.id, quantity: input.quantity })

        res.status(201).json({
            productId: (product || {}).id || null,
            priceId: price.id,
            paymentLink: link.url,
            reused: {
                product: product ? product.reused : !!input.productId,
                price: price.reused,
            },
        })
    } catch (error) {
        if (error instanceof BadRequestError) {
            res.status(400).json({ error: error.message })
            return
        }

        if (error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number") {
            res.status(error.statusCode).json({ error: (error).message || "Stripe error" })
            return
        }

        console.error("Unexpected error creating payment link:", error)
        res.status(500).json({ error: "Internal server error" })
    }
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`)
})