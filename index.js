const express = require("express");
const crypto = require("crypto");
const app = express();
const cors = require("cors");

const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
//middleware
app.use(express.json());
app.use(cors());
//dotenv
require("dotenv").config();
const port = process.env.PORT || 3000;
const stripe = require("stripe")(process.env.STRIPE_SECRET);

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@zapshift.fvekkpu.mongodb.net/?appName=zapshift`;

//traking id
function generateTrackingId() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, ""); // YYYYMMDD

  const random = crypto.randomBytes(3).toString("hex").toUpperCase(); // 6 chars

  return `PRC-${date}-${random}`;
}
// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();

    const db = client.db("zap_shift_db");
    const parcelsCollection = db.collection("parcels");
    const paymentCollection = db.collection("payments");

    //parcels api
    app.get("/parcels", async (req, res) => {
      const query = {};

      const { email } = req.query;
      if (email) {
        query.senderEmail = email;
      }

      const option = { sort: { createdAt: -1 } };

      const cursor = parcelsCollection.find(query, option);
      const result = await cursor.toArray();
      res.send(result);
    });

    //single data
    app.get("/parcels/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await parcelsCollection.findOne(query);
      res.send(result);
    });
    //create
    app.post("/parcels", async (req, res) => {
      const parcel = req.body;
      //parcel created time

      parcel.createdAt = new Date();
      const result = await parcelsCollection.insertOne(parcel);
      res.send(result);
    });

    //delete
    app.delete("/parcel/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };

      const deleteResult = await parcelsCollection.deleteOne(query);
      res.send(deleteResult);
    });

    //payment related APIS
    app.post("/create-checkout-session", async (req, res) => {
      const paymentInfo = req.body;

      const amount = Math.round(Number(paymentInfo.cost) * 100);
      const session = await stripe.checkout.sessions.create({
        line_items: [
          {
            // Provide the exact Price ID (for example, price_1234) of the product you want to sell
            price_data: {
              currency: "USD",
              unit_amount: amount,
              product_data: {
                name: paymentInfo.parcelName,
              },
            },

            quantity: 1,
          },
        ],
        customer_email: paymentInfo.senderEmail,
        mode: "payment",
        metadata: {
          parcelId: paymentInfo.parcelId,
          parcelName: paymentInfo.parcelName,
        },
        success_url: `${process.env.SITE_DOMAIN}/dashboard/payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.SITE_DOMAIN}/dashboard/payment-cancelled`,
      });
      console.log(session);

      res.send({ url: session.url });
    });

    //payment data update
    // app.patch("/payment-success", async (req, res) => {
    //   const sessionId = req.query.session_id;

    //   const session = await stripe.checkout.sessions.retrieve(sessionId);
    //   console.log("sessionId", session);

    //   if (session.payment_status == "paid") {
    //     const id = session.metadata.parcelId;
    //     const query = { _id: new ObjectId(id) };

    //     const update = {
    //       $set: { payementStatus: "paid", trakingId: generateTrackingId() },
    //     };
    //     console.log(trakingId);

    //     const result = await parcelsCollection.updateOne(query, update);

    //     const payment = {
    //       amount: session.amount_total / 100,
    //       currency: session.currency,
    //       customerEmail: session.customer_email,
    //       parcelId: session.metadata.parcelId,
    //       parcelName: session.metadata.parcelName,
    //       transactionId: session.payment_intent,
    //       paymentStatus: session.payment_status,
    //       paidAt: new Date(),
    //     };

    //     const resultPayment = await paymentCollection.insertOne(payment);
    //     res.send({
    //       success: true,
    //       modifyParcel: result,
    //       trakingId: trakingId,
    //       transactionId: session.payment_intent,
    //       paymentInfo: resultPayment,
    //     });
    //   }

    //   res.send({ success: true });
    // });

    app.patch("/payment-success", async (req, res) => {
      const sessionId = req.query.session_id;

      const session = await stripe.checkout.sessions.retrieve(sessionId);
      console.log("sessionId", session);

      if (session.payment_status == "paid") {
        const id = session.metadata.parcelId;
        const query = { _id: new ObjectId(id) };

        // ✅ Generate tracking ID first and store it in a variable
        const trackingId = generateTrackingId();

        const update = {
          $set: { payementStatus: "paid", trakingId: trackingId },
        };
        console.log(trackingId);

        const result = await parcelsCollection.updateOne(query, update);

        const payment = {
          amount: session.amount_total / 100,
          currency: session.currency,
          customerEmail: session.customer_email,
          parcelId: session.metadata.parcelId,
          parcelName: session.metadata.parcelName,
          transactionId: session.payment_intent,
          paymentStatus: session.payment_status,
          paidAt: new Date(),
        };

        const resultPayment = await paymentCollection.insertOne(payment);

        // ✅ Return the response inside the if block
        return res.send({
          success: true,
          modifyParcel: result,
          trakingId: trackingId, // ✅ Now this variable exists
          transactionId: session.payment_intent,
          paymentInfo: resultPayment,
        });
      }

      // Only reaches here if payment_status is not "paid"
      res.send({ success: false });
    });
    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
