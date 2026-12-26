// Use as a ref on an error message: scrolls to it when it appears, so it is never missed
// at the other end of a long form.
export default function bringIntoView(element) {
  element?.scrollIntoView({ block: 'center' });
}
