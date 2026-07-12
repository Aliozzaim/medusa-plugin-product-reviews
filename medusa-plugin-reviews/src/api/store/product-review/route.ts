import { MedusaRequest, MedusaResponse } from "@medusajs/medusa";

const MAX_LIMIT = 100;
const MAX_TITLE_LENGTH = 120;
const MAX_CONTENT_LENGTH = 5000;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;

type ReviewRecord = {
  id: string;
  rating: number;
  title: string;
  content: string;
  customer_name?: string | null;
  created_at?: Date | string;
};

const toPublicReview = (review: ReviewRecord) => ({
  id: review.id,
  rating: review.rating,
  title: review.title,
  content: review.content,
  customerName: review.customer_name ?? null,
  createdAt: review.created_at ?? null,
});

const parsePagination = (limit: unknown, offset: unknown) => {
  const requestedLimit = Number.parseInt(String(limit ?? "10"), 10);
  const requestedOffset = Number.parseInt(String(offset ?? "0"), 10);

  return {
    limit:
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, MAX_LIMIT)
        : 10,
    offset:
      Number.isFinite(requestedOffset) && requestedOffset >= 0
        ? requestedOffset
        : 0,
  };
};

const isTooLong = (value: string | undefined, max: number) =>
  typeof value === "string" && value.length > max;

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const productReviewService = req.scope.resolve("productReviewService");

    const {
      productId,
      variantId,
      limit = "10",
      offset = "0",
      field = "created_at",
      order = "DESC",
    } = req.query;

    const { limit: parsedLimit, offset: parsedOffset } = parsePagination(
      limit,
      offset
    );

    if (!productId && !variantId) {
      return res.status(400).json({
        message: "Either 'productId' or 'variantId' must be provided.",
      });
    }

    const allowedSortFields = ["created_at", "updated_at", "rating", "title"];
    const sortField = allowedSortFields.includes(field as string)
      ? (field as string)
      : "created_at";
    const sortOrder = (
      String(order).toUpperCase() === "ASC" ? "ASC" : "DESC"
    ) as "ASC" | "DESC";

    const { reviews, count } =
      await productReviewService.findByProductOrVariant(
      productId as string,
      variantId as string,
      { skip: parsedOffset, take: parsedLimit },
      { field: sortField, order: sortOrder }
      );

    if (!reviews || reviews.length === 0) {
      return res.status(404).json({
        message: "No reviews found for the given product or variant.",
      });
    }

    res.status(200).json({
      reviews: reviews.map(toPublicReview),
      count,
      limit: parsedLimit,
      offset: parsedOffset,
      sortOrder,
    });
  } catch (error) {
    console.error("Error fetching product reviews:", error);
    res.status(500).json({
      message: "Internal server error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const productReviewService = req.scope.resolve("productReviewService");

    const {
      product_id,
      variant_id,
      rating,
      title,
      content,
      customer_name,
      customer_email,
    } = req.body as {
      product_id: string;
      variant_id: string;
      rating: number;
      title: string;
      content: string;
      customer_name?: string;
      customer_email?: string;
    };

    const missingFields: string[] = [];

    if (!product_id) missingFields.push("product_id");
    if (!variant_id) missingFields.push("variant_id");
    if (rating === undefined || rating === null) missingFields.push("rating");
    if (!title) missingFields.push("title");
    if (!content) missingFields.push("content");
    if (!customer_email) missingFields.push("customer_email");

    if (missingFields.length > 0) {
      return res.status(400).json({
        error: "Missing required field(s).",
        missing: missingFields,
      });
    }

    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({
        error: "Rating must be an integer between 1 and 5.",
      });
    }

    if (
      isTooLong(title, MAX_TITLE_LENGTH) ||
      isTooLong(content, MAX_CONTENT_LENGTH) ||
      isTooLong(customer_name, MAX_NAME_LENGTH) ||
      isTooLong(customer_email, MAX_EMAIL_LENGTH)
    ) {
      return res.status(400).json({
        error: "One or more fields exceed the allowed length.",
      });
    }

    if (!isValidEmail(customer_email)) {
      return res.status(400).json({
        error: "customer_email must be a valid email address.",
      });
    }

    const productService = req.scope.resolve("productService");
    const productVariantService = req.scope.resolve("productVariantService");

    try {
      await productService.retrieve(product_id);
      const variant = await productVariantService.retrieve(variant_id);

      if (variant.product_id !== product_id) {
        return res.status(400).json({
          error: "variant_id must belong to the provided product_id.",
        });
      }
    } catch {
      return res.status(400).json({
        error: "product_id or variant_id does not exist.",
      });
    }

    const review = await productReviewService.create({
      product_id,
      variant_id,
      rating: numericRating,
      title,
      content,
      customer_name,
      customer_email,
      approved: false,
    });

    res.status(200).json({ review: review ? toPublicReview(review) : null });
  } catch (error) {
    console.error("Failed to create product review:", error);
    res.status(500).json({
      error: "An unexpected error occurred while creating the product review.",
      details: error instanceof Error ? error.message : String(error),
    });
  }
};
