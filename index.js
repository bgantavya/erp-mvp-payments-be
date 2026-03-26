import "dotenv/config"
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

const successUrl = process.env.SUCCESS_URL
const cancelUrl = process.env.CANCEL_URL

const findProductByExternalId = async (externalId) => {
    const query = `active:'true' AND metadata['externalId']:'${externalId}'`
    const result = await stripe.products.search({ query, limit: 1 })
    return result.data[0] || null
}


app.get("/health", (_req, res) => {
    res.json({ status: "ok" })
})

app.post("/payment-links", async (req, res) => {
    try {
        const body = req.body || {}
        const externalId = body.id || body.Id || body.ID
        const { amount, currency, name, description } = body

        if (!externalId) {
            throw new BadRequestError("Provide id to tie product with your record.")
        }

        const amountNumber = Number(amount)
        const hasAmount = Number.isFinite(amountNumber)
        const normalizedCurrency = currency ? String(currency).toLowerCase() : undefined

        let product = await findProductByExternalId(externalId)
        let productReused = Boolean(product)

        if (!product) {
            if (!hasAmount || !normalizedCurrency) {
                throw new BadRequestError("Provide amount and currency when creating a new product.")
            }

            product = await stripe.products.create({
                name: name || "Invoice",
                description: description || "Payment link",
                metadata: { externalId },
            })
        }

        // If we already stored a payment link on this product, return it if active
        if (product.metadata && product.metadata.paymentLinkId) {
            try {
                const existingLink = await stripe.paymentLinks.retrieve(product.metadata.paymentLinkId)
                if (existingLink.active) {
                    res.status(200).json({
                        productId: product.id,
                        priceId: null,
                        paymentLink: existingLink.url,
                        reused: {
                            product: true,
                            price: true,
                            paymentLink: true,
                        },
                    })
                    return
                }
            } catch (_e) {
                // If retrieval fails, fall through to create fresh link
            }
        }

        // Try to reuse existing active price for this product
        const priceSearch = await stripe.prices.search({
            query: `active:'true' AND product:'${product.id}'`,
            limit: 1,
        })

        let price = priceSearch.data[0] || null
        let priceReused = Boolean(price)

        if (!price) {
            if (!hasAmount || !normalizedCurrency) {
                throw new BadRequestError("Provide amount and currency to create a new price.")
            }

            price = await stripe.prices.create({
                product: product.id,
                currency: normalizedCurrency,
                unit_amount: Math.round(amountNumber * 100),
                metadata: { externalId },
            })
            priceReused = false
        }

        const link = await stripe.paymentLinks.create({
            line_items: [
                {
                    price: price.id,
                    quantity: 1,
                },
            ],
            metadata: { externalId },
        })

        // Store link id on product for future reuse
        await stripe.products.update(product.id, {
            metadata: { ...product.metadata, paymentLinkId: link.id },
        })

        res.status(201).json({
            productId: product.id,
            priceId: price.id,
            paymentLink: link.url,
            reused: {
                product: productReused,
                price: priceReused,
                paymentLink: false,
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