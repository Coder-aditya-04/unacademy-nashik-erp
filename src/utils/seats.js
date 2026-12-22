// A batch keeps two numbers: totalSeats (the size of the batch) and capacity
// (seats still free, lowered by one each time Accounts admits a student).
// Screens that count the students themselves must start from totalSeats, or
// every admission is taken off twice and a half-empty batch reads "Full".
// Old batches have only capacity.
export const totalSeatsOf = (batch, fallback = 60) => Number(batch?.totalSeats) || Number(batch?.capacity) || fallback;
