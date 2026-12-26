/* Payment settings for the Rawash site.
 *
 * api: the address of the rawash-pay Worker (Cloudflare gives you one after
 *      the first deploy, e.g. https://rawash-pay.YOURNAME.workers.dev).
 *      Leave it empty and the site behaves exactly as before: cash on delivery
 *      and InstaPay only, no pay button, nothing breaks.
 *
 * deliveryOnline: true  = the customer pays the food + delivery online
 *                 false = the customer pays only the food online and hands the
 *                         delivery fee to the driver in cash
 */
window.RAWASH_PAY = {
  api: 'https://rawash-pay.karimanpary.workers.dev',
  deliveryOnline: true,
  /* Automatic discount: percent off the items subtotal, no code needed.
     Above 0 the coupon box is hidden and the worker applies the same percent
     (its AUTO_DISCOUNT_PCT must match this number). 0 turns it off and the
     coupon codes work exactly as before. */
  autoDiscount: 10,
  /* Card / wallet payment through EasyKash. Off until the seller key is
     confirmed rotated in the EasyKash dashboard. Cash and InstaPay stay on. */
  card: false
};
