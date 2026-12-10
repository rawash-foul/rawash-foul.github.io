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
  /* Card / wallet payment through EasyKash. Off until the seller key is
     confirmed rotated in the EasyKash dashboard. Cash and InstaPay stay on. */
  card: false
};
